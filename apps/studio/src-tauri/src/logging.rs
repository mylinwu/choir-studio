use serde_json::{json, Value};
use std::{
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

const MAX_BYTES: u64 = 2 * 1024 * 1024;
const ARCHIVES: usize = 5;
static LOGGER: OnceLock<Mutex<Logger>> = OnceLock::new();

struct Logger {
    dir: PathBuf,
    session: String,
    limit: u64,
}
fn now() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
fn bounded(s: &str, limit: usize) -> String {
    s.chars().take(limit).collect()
}
impl Logger {
    fn file(&self, index: usize) -> PathBuf {
        self.dir.join(if index == 0 {
            "choir.jsonl".into()
        } else {
            format!("choir.{index}.jsonl")
        })
    }
    fn write(&self, level: &str, source: &str, message: &str, stack: &str) -> std::io::Result<()> {
        fs::create_dir_all(&self.dir)?;
        let line = json!({
            "timestamp": now(), "session": self.session,
            "version": env!("CARGO_PKG_VERSION"), "pid": std::process::id(),
            "level": level, "source": bounded(source, 200),
            "message": bounded(message, 8000), "stack": bounded(stack, 16000)
        })
        .to_string()
            + "\n";
        if self.file(0).metadata().map(|m| m.len()).unwrap_or(0) + line.len() as u64 > self.limit {
            if self.file(ARCHIVES).exists() {
                fs::remove_file(self.file(ARCHIVES))?;
            }
            for i in (0..ARCHIVES).rev() {
                if self.file(i).exists() {
                    fs::rename(self.file(i), self.file(i + 1))?;
                }
            }
        }
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.file(0))?;
        file.write_all(line.as_bytes())?;
        file.flush()
    }
    fn info(&self) -> Result<Value, String> {
        let (mut errors, mut warnings, mut bytes) = (0_u64, 0_u64, 0_u64);
        for i in 0..=ARCHIVES {
            let path = self.file(i);
            if !path.exists() {
                continue;
            }
            let file = fs::File::open(path).map_err(|e| e.to_string())?;
            bytes += file.metadata().map_err(|e| e.to_string())?.len();
            for line in BufReader::new(file).lines() {
                if let Ok(v) = serde_json::from_str::<Value>(&line.map_err(|e| e.to_string())?) {
                    match v["level"].as_str() {
                        Some("error") => errors += 1,
                        Some("warn") => warnings += 1,
                        _ => (),
                    }
                }
            }
        }
        Ok(
            json!({"path":self.dir.to_string_lossy(), "errors":errors, "warnings":warnings, "bytes":bytes}),
        )
    }
}
pub fn init(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let mut dir = app.path().app_log_dir()?;
    if std::env::var_os("CHOIR_TEST_PROFILE").is_some() {
        dir = dir
            .join("test-profile")
            .join(std::process::id().to_string());
    }
    fs::create_dir_all(&dir)?;
    let logger = Logger {
        dir,
        session: format!("{}-{}", now(), std::process::id()),
        limit: MAX_BYTES,
    };
    logger.write(
        "info",
        "app.start",
        &format!(
            "os={} arch={}",
            std::env::consts::OS,
            std::env::consts::ARCH
        ),
        "",
    )?;
    let _ = LOGGER.set(Mutex::new(logger));
    Ok(())
}
pub fn record(level: &str, source: &str, message: &str, stack: &str) -> Result<(), String> {
    LOGGER
        .get()
        .ok_or("日志系统尚未初始化")?
        .lock()
        .map_err(|_| "日志锁不可用")?
        .write(level, source, message, stack)
        .map_err(|e| e.to_string())
}
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // Avoid waiting on a logger lock if a panic occurred while holding it.
        if let Some(Ok(logger)) = LOGGER.get().map(|l| l.try_lock()) {
            let _ = logger.write(
                "error",
                "rust.panic",
                &info.to_string(),
                &std::backtrace::Backtrace::force_capture().to_string(),
            );
        }
        previous(info);
    }));
}
#[tauri::command]
pub fn write_log(
    level: String,
    source: String,
    message: String,
    stack: String,
) -> Result<(), String> {
    if !matches!(level.as_str(), "info" | "warn" | "error") {
        return Err("日志级别无效".into());
    }
    record(&level, &source, &message, &stack)
}
#[tauri::command]
pub fn log_info() -> Result<Value, String> {
    LOGGER
        .get()
        .ok_or("日志系统尚未初始化")?
        .lock()
        .map_err(|_| "日志锁不可用")?
        .info()
}
#[tauri::command]
pub fn open_log_folder() -> Result<(), String> {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return Err("手机端无法打开日志文件夹".into());
    }
    let dir = LOGGER
        .get()
        .ok_or("日志系统尚未初始化")?
        .lock()
        .map_err(|_| "日志锁不可用")?
        .dir
        .clone();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let mut cmd = std::process::Command::new("explorer.exe");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(dir)
        .spawn()
        .map_err(|e| format!("打开日志文件夹失败：{e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unicode_rotation_and_statistics() {
        let dir = std::env::temp_dir().join(format!("choir-logs-{}-{}", std::process::id(), now()));
        let logger = Logger {
            dir: dir.clone(),
            session: "test".into(),
            limit: 1,
        };
        for i in 0..10 {
            logger
                .write(
                    if i % 2 == 0 { "error" } else { "warn" },
                    "测试",
                    "中文🎵\n换行",
                    "堆栈",
                )
                .unwrap();
        }
        let info = logger.info().unwrap();
        assert_eq!(info["errors"], 3);
        assert_eq!(info["warnings"], 3);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 6);
        let text = fs::read_to_string(logger.file(0)).unwrap();
        assert_eq!(text.lines().count(), 1);
        let row: Value = serde_json::from_str(text.trim()).unwrap();
        assert_eq!(row["message"], "中文🎵\n换行");
        fs::remove_dir_all(dir).unwrap();
    }
}
