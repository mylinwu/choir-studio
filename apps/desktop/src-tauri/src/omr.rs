use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::{
    fs,
    process::Command,
    thread,
    time::{Duration, Instant},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
static RUNNING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
struct Guard;
impl Drop for Guard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst)
    }
}
#[tauri::command]
pub fn cancel_scan() {
    CANCEL.store(true, Ordering::SeqCst)
}
fn search(root: &Path, depth: usize) -> Option<PathBuf> {
    if depth == 0 {
        return None;
    }
    for e in fs::read_dir(root).ok()?.flatten() {
        let file = e.path();
        if file.is_symlink() {
            continue;
        }
        if file.is_dir() {
            if let Some(path) = search(&file, depth - 1) {
                return Some(path);
            }
        } else if matches!(
            file.extension().and_then(|x| x.to_str()),
            Some("mxl" | "musicxml")
        ) {
            return Some(file);
        }
    }
    None
}
#[tauri::command]
pub async fn scan_score(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("已有识谱任务".into());
    }
    CANCEL.store(false, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = Guard;
        let engine = if cfg!(windows) {
            PathBuf::from(r"C:\Program Files\Audiveris\Audiveris.exe")
        } else {
            PathBuf::from("/Applications/Audiveris.app/Contents/MacOS/Audiveris")
        };
        if !engine.is_file() {
            return Err(format!(
                "未找到可选识谱引擎。可在本机安装 Audiveris 或直接导入 MXL。检测位置 {}",
                engine.display()
            ));
        }
        let source = app
            .dialog()
            .file()
            .add_filter("扫描乐谱", &["pdf", "png", "jpg", "jpeg", "tif", "tiff"])
            .blocking_pick_file()
            .ok_or("已取消")?
            .into_path()
            .map_err(|e| e.to_string())?;
        let folder = app
            .path()
            .app_cache_dir()
            .map_err(|e| e.to_string())?
            .join("scan")
            .join(format!(
                "{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            ));
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let mut command = Command::new(engine);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .args(["-batch", "-export", "-output"])
            .arg(&folder)
            .arg("--")
            .arg(source)
            .spawn()
            .map_err(|e| e.to_string())?;
        let start = Instant::now();
        loop {
            if CANCEL.load(Ordering::SeqCst) || start.elapsed() > Duration::from_secs(900) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("已取消或超过 15 分钟".into());
            }
            if let Some(exit) = child.try_wait().map_err(|e| e.to_string())? {
                if !exit.success() {
                    return Err("扫描识谱未成功，请检查扫描件清晰度".into());
                }
                break;
            }
            thread::sleep(Duration::from_millis(250));
        }
        let file = search(&folder, 4).ok_or("未产生可用的 MusicXML")?;
        Ok(tauri::ipc::Response::new(
            fs::read(file).map_err(|e| e.to_string())?,
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
