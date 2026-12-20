use partsong_native_reader::{PageIn, Reader};
use std::{
    io::Read,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::Instant,
};
use tauri::{
    ipc::InvokeBody, path::BaseDirectory, plugin, AppHandle, Emitter, Manager, State, Wry,
};
use tauri_plugin_fs::FsExt;

const MAX_PNG: usize = 24 * 1024 * 1024;
const MAX_PIXELS: usize = 5_000_000;
static READER: OnceLock<Reader> = OnceLock::new();
static ACTIVE: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

pub struct ImagePicker(plugin::PluginHandle<Wry>);

pub fn image_picker() -> plugin::TauriPlugin<Wry> {
    plugin::Builder::new("score-image-picker")
        .setup(|app, api| {
            app.manage(ImagePicker(api.register_android_plugin(
                "studio.choir.app",
                "ScoreImagePickerPlugin",
            )?));
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn pick_mobile_score_image(
    app: AppHandle,
    picker: State<'_, ImagePicker>,
    camera: bool,
) -> Result<Option<serde_json::Value>, String> {
    use base64::Engine;
    let response: serde_json::Value = picker
        .0
        .run_mobile_plugin_async("pick", serde_json::json!({ "camera": camera }))
        .await
        .map_err(|e| e.to_string())?;
    if response.is_null() {
        return Ok(None);
    }
    let file = response["file"].as_str().ok_or("没有收到照片")?;
    if !file.starts_with("picked-")
        || Path::new(file).file_name().and_then(|s| s.to_str()) != Some(file)
    {
        return Err("照片临时文件无效".into());
    }
    let path = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("score-image-picker")
        .join(file);
    let name = response["name"].as_str().unwrap_or("谱面").to_owned();
    tauri::async_runtime::spawn_blocking(move || {
        const LIMIT: usize = 64 * 1024 * 1024;
        let mut bytes = Vec::new();
        let result = std::fs::File::open(&path).and_then(|source| source.take((LIMIT + 1) as u64).read_to_end(&mut bytes));
        let _ = std::fs::remove_file(&path);
        result.map_err(|e| format!("读取照片失败：{e}"))?;
        if bytes.is_empty() || bytes.len() > LIMIT {
            return Err("照片为空或超过 64 MB".into());
        }
        Ok(Some(serde_json::json!({ "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes) })))
    }).await.map_err(|e| e.to_string())?
}

struct Job;

impl Drop for Job {
    fn drop(&mut self) {
        *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

fn reader(app: &AppHandle) -> Result<&'static Reader, String> {
    if let Some(reader) = READER.get() {
        return Ok(reader);
    }
    let model = |name: &str| {
        let path = app
            .path()
            .resolve(format!("homr-models/{name}.onnx"), BaseDirectory::Resource)
            .map_err(|e| e.to_string())?;
        app.fs().read(path).map_err(|e| format!("{name}: {e}"))
    };
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().min(4));
    let loaded = Reader::new(
        &model("segnet")?,
        &model("encoder")?,
        &model("decoder")?,
        &model("pieces")?,
        &model("relations")?,
        threads,
    )?;
    Ok(READER.get_or_init(|| loaded))
}

fn read_png(bytes: &[u8]) -> Result<(Vec<u8>, usize, usize), String> {
    let bad_image = |e: png::DecodingError| format!("无法读取谱面图片：{e}");
    let mut decoder = png::Decoder::new(bytes);
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut source = decoder.read_info().map_err(bad_image)?;
    let (w, h) = (source.info().width as usize, source.info().height as usize);
    if w < 32 || h < 32 || w.saturating_mul(h) > MAX_PIXELS {
        return Err("谱面图片尺寸无效，请选择清晰的整页图片".into());
    }
    let mut pixels = vec![0; source.output_buffer_size()];
    let frame = source.next_frame(&mut pixels).map_err(bad_image)?;
    pixels.truncate(frame.buffer_size());
    let rgba = match frame.color_type {
        png::ColorType::Rgba => pixels,
        png::ColorType::Rgb => pixels
            .chunks_exact(3)
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        png::ColorType::Grayscale => pixels.into_iter().flat_map(|g| [g, g, g, 255]).collect(),
        png::ColorType::GrayscaleAlpha => pixels
            .chunks_exact(2)
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        png::ColorType::Indexed => return Err("谱面图片色彩格式无效".into()),
    };
    Ok((rgba, w, h))
}

#[tauri::command]
pub async fn recognize_mobile_image(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<serde_json::Value, String> {
    let id = request
        .headers()
        .get("x-job")
        .and_then(|h| h.to_str().ok())
        .filter(|s| !s.is_empty() && s.len() <= 64)
        .ok_or("缺少识谱任务编号")?
        .to_owned();
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) if bytes.len() <= MAX_PNG => bytes.clone(),
        InvokeBody::Json(serde_json::Value::Array(bytes)) if bytes.len() <= MAX_PNG => bytes
            .iter()
            .map(|v| {
                v.as_u64()
                    .filter(|&n| n <= 255)
                    .map(|n| n as u8)
                    .ok_or("无效的谱面图片数据")
            })
            .collect::<Result<Vec<_>, _>>()?,
        _ => return Err("谱面图片数据无效或超过大小限制".into()),
    };
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        if active.is_some() {
            return Err("已有识谱任务".into());
        }
        *active = Some((id.clone(), Arc::clone(&stop)));
    }
    let task = Job;
    tauri::async_runtime::spawn_blocking(move || {
        let _task = task;
        let started = Instant::now();
        let emit = |stage: &str| {
            let _ = app.emit(
                "mobile-recognition",
                serde_json::json!({ "id": id, "stage": stage }),
            );
        };
        let (rgba, w, h) = read_png(&bytes)?;
        drop(bytes);
        emit("正在加载离线识谱模型");
        let reader = reader(&app).map_err(|e| {
            let _ = crate::logging::record("error", "homr.models", &e, "");
            "离线识谱模型加载失败，请重新安装完整 APK".to_owned()
        })?;
        if stop.load(Ordering::Relaxed) {
            return Err("已取消".into());
        }
        emit("正在寻找五线谱表");
        let page = PageIn {
            rgba: &rgba,
            w,
            h,
            systems: Vec::new(),
            photo_w: 0,
            drawing: None,
        };
        let read = reader
            .recognise(
                &page,
                None,
                &|message| {
                    if message == "Found the staffs" {
                        emit("正在识别音符和声部");
                    }
                },
                &stop,
            )
            .map_err(|e| {
                if e.stopped || stop.load(Ordering::Relaxed) {
                    return "已取消".to_owned();
                }
                let _ = crate::logging::record("warn", "homr.recognize", &e.msg, "");
                "未能读出完整的五线谱。请确认整页入镜、图像清晰，再重拍或选择其他图片。".to_owned()
            })?;
        if stop.load(Ordering::Relaxed) {
            return Err("已取消".into());
        }
        Ok(serde_json::json!({ "xml": read.musicxml, "ms": started.elapsed().as_millis() }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_mobile_recognition(id: String) {
    let active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, stop)) = active.as_ref().filter(|(running, _)| running == &id) {
        stop.store(true, Ordering::Relaxed);
    }
}
