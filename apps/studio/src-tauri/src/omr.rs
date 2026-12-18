use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
const MOBILE: bool = cfg!(any(target_os = "android", target_os = "ios"));
static ACTIVE: Mutex<Option<String>> = Mutex::new(None);
static CANCEL: AtomicBool = AtomicBool::new(false);
struct Task(PathBuf);
impl Drop for Task {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
        *ACTIVE.lock().unwrap() = None;
    }
}
fn runtime(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("Audiveris");
    if cfg!(debug_assertions) && !folder.exists() {
        return Ok(
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../.artifacts/omr/Audiveris")
        );
    }
    Ok(folder)
}
fn program(folder: &Path) -> PathBuf {
    folder.join(if cfg!(windows) {
        "Audiveris.exe"
    } else {
        "Audiveris.app/Contents/MacOS/Audiveris"
    })
}
#[tauri::command]
pub fn get_engine_status(app: tauri::AppHandle) -> Result<bool, String> {
    if MOBILE {
        return Ok(false);
    }
    let d = runtime(&app)?;
    Ok(program(&d).is_file() && d.join("tessdata/eng.traineddata").is_file())
}
#[tauri::command]
pub fn cancel_recognition(id: String) {
    if ACTIVE.lock().unwrap().as_ref() == Some(&id) {
        CANCEL.store(true, Ordering::SeqCst)
    }
}
fn cache(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join(
        if std::env::var_os("CHOIR_TEST_PROFILE").is_some() {
            "omr-test-v3"
        } else {
            "omr-5.11-v3"
        },
    ))
}
#[tauri::command]
pub fn clear_recognition_cache(app: tauri::AppHandle) -> Result<(), String> {
    let lock = ACTIVE.lock().unwrap();
    if lock.is_some() {
        return Err("请等待识谱完成".into());
    }
    let d = cache(&app)?;
    if d.is_dir() && !d.is_symlink() {
        fs::remove_dir_all(d).map_err(|e| e.to_string())?
    }
    Ok(())
}
fn collect(dir: &Path, depth: u8, all: &mut Vec<PathBuf>) -> Result<(), String> {
    if depth == 0 {
        return Ok(());
    }
    for f in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let p = f.path();
        if p.is_symlink() {
            continue;
        }
        if p.is_dir() {
            collect(&p, depth - 1, all)?
        } else if matches!(
            p.extension().and_then(|s| s.to_str()),
            Some("mxl" | "musicxml")
        ) {
            all.push(p)
        }
    }
    Ok(())
}
fn recognize(
    app: tauri::AppHandle,
    id: String,
    ext: String,
    bytes: Vec<u8>,
    retry: bool,
) -> Result<Value, String> {
    let dir = runtime(&app)?;
    let exe = program(&dir);
    if !exe.is_file() {
        return Err("此安装包缺少识谱组件，请使用含 Audiveris 的完整桌面版".into());
    }
    let root = cache(&app)?;
    let key = format!("{:x}", Sha256::digest(&bytes));
    let hit = root.join(format!("{key}-{ext}.json"));
    let tmp = root.join(format!("job-{id}"));
    if tmp.exists() {
        return Err("识谱任务目录已存在".into());
    }
    {
        let mut lock = ACTIVE.lock().unwrap();
        if lock.is_some() {
            return Err("已有识谱任务".into());
        }
        *lock = Some(id.clone());
        CANCEL.store(false, Ordering::SeqCst);
    }
    let _task = Task(tmp.clone());
    if !retry {
        if let Ok(b) = fs::read(&hit) {
            if let Ok(mut data) = serde_json::from_slice::<Value>(&b) {
                data["cached"] = json!(true);
                return Ok(data);
            }
        }
    }
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    fs::create_dir(&tmp).map_err(|e| e.to_string())?;
    let input = tmp.join(format!("input.{ext}"));
    fs::write(&input, bytes).map_err(|e| e.to_string())?;
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.env("TESSDATA_PREFIX", dir.join("tessdata"))
        .current_dir(&tmp)
        .args(["-batch", "-transcribe", "-export", "-swap", "-output"])
        .arg(&tmp)
        .arg("--")
        .arg(&input)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let stderr = child.stderr.take().unwrap();
    let stderr_id = id.clone();
    let errors = thread::spawn(move || {
        for line in BufReader::new(stderr).split(b'\n').map_while(Result::ok) {
            let text = String::from_utf8_lossy(&line);
            if !text.trim().is_empty() {
                let _ = crate::logging::record(
                    "warn",
                    &format!("audiveris.stderr.{stderr_id}"),
                    &text,
                    "",
                );
            }
        }
    });
    let log = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut pages = 0;
        let mut staves = 0;
        let mut failed = false;
        for line in BufReader::new(log).split(b'\n').map_while(Result::ok) {
            let l = String::from_utf8_lossy(&line);
            if l.contains("WARN")
                || l.contains("ERROR")
                || l.contains("Exception")
                || l.contains("Error processing")
            {
                let level = if l.contains("ERROR")
                    || l.contains("Exception")
                    || l.contains("Error processing")
                {
                    "error"
                } else {
                    "warn"
                };
                let _ = crate::logging::record(level, &format!("audiveris.stdout.{id}"), &l, "");
            }
            if l.contains("Error processing stub") || l.contains("Sheet removed") {
                failed = true
            }
            if let Some((_, groups)) = l.split_once("Systems: ") {
                for group in groups.split('[').skip(1) {
                    staves += group
                        .split(']')
                        .next()
                        .unwrap_or("")
                        .split(',')
                        .filter(|v| v.trim().parse::<u32>().is_ok())
                        .count();
                }
            }
            if l.contains("raw measures:") {
                pages += 1
            }
            if l.contains("StepMonitoring") {
                let step = l.split('|').next_back().unwrap_or("").trim();
                let _ = app.emit("recognition", json!({"id":id,"pages":pages,"step":step}));
            }
        }
        (pages, failed, staves)
    });
    let start = Instant::now();
    let status = loop {
        if CANCEL.load(Ordering::SeqCst) || start.elapsed() > Duration::from_secs(900) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            let _ = errors.join();
            return Err("识谱已取消或超时".into());
        }
        if let Some(code) = child.try_wait().map_err(|e| e.to_string())? {
            break code.success();
        }
        thread::sleep(Duration::from_millis(160))
    };
    let (pages, failed, staves) = reader.join().unwrap_or((0, true, 0));
    let _ = errors.join();
    let mut paths = vec![];
    collect(&tmp, 4, &mut paths)?;
    paths.sort_by_key(|p| (p.to_string_lossy().len(), p.clone()));
    if paths.is_empty() {
        return Err("未能建立完整谱面。请裁掉多余边框、扶正后重试，或导入 MusicXML。".into());
    }
    let mut files = vec![];
    let mut total = 0;
    for p in paths {
        let b = fs::read(p).map_err(|e| e.to_string())?;
        total += b.len();
        if total > 67108864 {
            return Err("识谱输出过大，请分册导入".into());
        }
        files.push(STANDARD.encode(b))
    }
    let data = json!({"files":files,"pages":pages,"systems":staves,"partial":failed||!status,"cached":false,"ms":start.elapsed().as_millis()});
    if status && !failed {
        if let Ok(b) = serde_json::to_vec(&data) {
            let _ = fs::write(hit, b);
        }
    }
    Ok(data)
}
#[tauri::command]
pub async fn start_recognition(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<Value, String> {
    let header = |s: &str| {
        request
            .headers()
            .get(s)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned()
    };
    if MOBILE {
        return Err("手机端暂不支持照片和扫描件识谱，请在电脑版导入并校对后，通过分享的 .choir 工程导入".into());
    }
    let id = header("x-job");
    let ext = header("x-ext");
    let retry = header("x-retry") == "1";
    if id.len() != 36
        || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        || !matches!(
            ext.as_str(),
            "pdf" | "jpg" | "jpeg" | "png" | "tif" | "tiff" | "bmp"
        )
    {
        return Err("不支持的文件".into());
    }
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) if !b.is_empty() && b.len() <= 67108864 => b.clone(),
        _ => return Err("文件为空或超过 64 MB".into()),
    };
    tauri::async_runtime::spawn_blocking(move || recognize(app, id, ext, bytes, retry))
        .await
        .map_err(|e| e.to_string())?
}
