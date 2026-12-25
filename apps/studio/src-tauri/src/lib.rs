use std::{
    ffi::{c_char, c_void, CStr, CString},
    path::Path,
    ptr,
};
use tauri::Manager;
mod logging;
#[cfg(target_os = "android")]
mod mobile_homr;
mod omr;
mod scan;
// Android has no linkable system SQLite, so the bundled copy from libsqlite3-sys provides the symbols.
#[cfg(target_os = "android")]
use libsqlite3_sys as _;
type DB = *mut c_void;
#[cfg_attr(windows, link(name = "winsqlite3"))]
#[cfg_attr(not(any(windows, target_os = "android")), link(name = "sqlite3"))]
extern "C" {
    fn sqlite3_open(file: *const c_char, db: *mut DB) -> i32;
    fn sqlite3_close(db: DB) -> i32;
    fn sqlite3_exec(
        db: DB,
        sql: *const c_char,
        cb: Option<unsafe extern "C" fn(DB, i32, *mut *mut c_char, *mut *mut c_char) -> i32>,
        ctx: DB,
        err: *mut *mut c_char,
    ) -> i32;
    fn sqlite3_errmsg(db: DB) -> *const c_char;
    fn sqlite3_busy_timeout(db: DB, ms: i32) -> i32;
}
unsafe extern "C" fn first(ctx: DB, _: i32, args: *mut *mut c_char, _: *mut *mut c_char) -> i32 {
    if !(*args).is_null() {
        *(ctx as *mut String) = CStr::from_ptr(*args).to_string_lossy().into_owned();
    }
    0
}
fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}
// All connections are short lived and used on the same blocking thread.
// SQLite runs the callback synchronously while the result string is alive.
fn access(
    path: &Path,
    key: &str,
    value: Option<String>,
    index: Option<String>,
) -> Result<String, String> {
    let path = CString::new(path.to_string_lossy().as_bytes()).map_err(|_| "路径无效")?;
    let put = |key: &str, value: &str| {
        let k = quote(key);
        format!("INSERT OR REPLACE INTO library VALUES ({k},{},(SELECT value FROM library WHERE id={k}))", quote(value))
    };
    let action = match value {
        None => format!("SELECT value FROM library WHERE id={}", quote(key)),
        Some(s) if s.is_empty() => format!("DELETE FROM library WHERE id={}", quote(key)),
        Some(s) => match index {
            Some(meta) => format!(
                "BEGIN IMMEDIATE;{};{};COMMIT",
                put(key, &s),
                put("index", &meta)
            ),
            None => put(key, &s),
        },
    };
    let sql=CString::new(format!("CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,value TEXT,previous TEXT);{action};")).map_err(|_|"数据无效")?;
    let mut result = String::new();
    unsafe {
        let mut db = ptr::null_mut();
        let rc = sqlite3_open(path.as_ptr(), &mut db);
        if db.is_null() {
            return Err("曲库无法打开".into());
        }
        sqlite3_busy_timeout(db, 5000);
        let answer = if rc == 0
            && sqlite3_exec(
                db,
                sql.as_ptr(),
                Some(first),
                (&mut result as *mut String).cast(),
                ptr::null_mut(),
            ) == 0
        {
            Ok(result)
        } else {
            Err(CStr::from_ptr(sqlite3_errmsg(db))
                .to_string_lossy()
                .into_owned())
        };
        sqlite3_close(db);
        answer
    }
}
#[tauri::command]
async fn library(
    app: tauri::AppHandle,
    key: String,
    value: Option<String>,
    index: Option<String>,
) -> Result<String, String> {
    let mut dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    if std::env::var_os("CHOIR_TEST_PROFILE").is_some() {
        dir = dir
            .join("test-profile")
            .join(std::process::id().to_string());
    }
    if value.is_some()
        && dir.join("library.sqlite").is_file()
        && !dir.join("pre-v2.sqlite").exists()
    {
        let tmp = dir.join("pre-v2.tmp");
        std::fs::copy(dir.join("library.sqlite"), &tmp)
            .and_then(|_| std::fs::rename(tmp, dir.join("pre-v2.sqlite")))
            .map_err(|e| e.to_string())?;
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        access(&dir.join("library.sqlite"), &key, value, index)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn capabilities() -> serde_json::Value {
    let mobile = cfg!(any(target_os = "android", target_os = "ios"));
    serde_json::json!({ "mobile": mobile, "omr": !mobile, "imageOmr": cfg!(target_os = "android"), "logFolder": !mobile })
}
// 其他应用（如微信）分享来的文件由 MainActivity 放在 cache/incoming/<时间戳>/ 下，取走后即删除。
#[tauri::command]
fn take_incoming(app: tauri::AppHandle) -> Result<Vec<serde_json::Value>, String> {
    use base64::Engine;
    let root = app.path().cache_dir().map_err(|e| e.to_string())?.join("incoming");
    let Ok(dirs) = std::fs::read_dir(&root) else {
        return Ok(vec![]);
    };
    let mut dirs: Vec<_> = dirs.flatten().map(|d| d.path()).filter(|p| p.is_dir()).collect();
    dirs.sort();
    let mut files = vec![];
    // Leave subsequent files on disk until the current import is saved.
    for dir in dirs {
        if !files.is_empty() {
            break;
        }
        let found = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|f| f.path())
            .find(|p| p.is_file() && p.extension().is_some_and(|e| e != "part"));
        if let Some(path) = found {
            if let Ok(bytes) = std::fs::read(&path) {
                let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
                let data = base64::engine::general_purpose::STANDARD.encode(bytes);
                files.push(serde_json::json!({ "name": name, "data": data }));
            }
        }
        // 仍在复制中的目录只有 .part 文件，保留到下次再取。
        if !std::fs::read_dir(&dir)
            .map(|mut d| d.any(|f| f.is_ok_and(|f| f.path().extension().is_some_and(|e| e == "part"))))
            .unwrap_or(false)
        {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    Ok(files)
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    logging::install_panic_hook();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(mobile_homr::image_picker());
    let result = builder
        .setup(|app| logging::init(app.handle()))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            logging::write_log,
            logging::log_info,
            logging::open_log_folder,
            capabilities,
            take_incoming,
            library,
            #[cfg(target_os = "android")]
            mobile_homr::pick_mobile_score_image,
            #[cfg(target_os = "android")]
            mobile_homr::recognize_mobile_image,
            #[cfg(target_os = "android")]
            mobile_homr::cancel_mobile_recognition,
            scan::scan_score,
            scan::cancel_scan,
            omr::start_recognition,
            omr::cancel_recognition,
            omr::get_engine_status,
            omr::clear_recognition_cache
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        let _ = logging::record("error", "app.runtime", &error.to_string(), "");
        panic!("启动失败：{error}");
    }
}
#[test]
fn roundtrip() {
    let path = std::env::temp_dir().join(format!("choir-test-{}.db", std::process::id()));
    access(&path, "诗'歌", Some("合唱'🎵".into()), Some("目录".into())).unwrap();
    assert_eq!(access(&path, "诗'歌", None, None).unwrap(), "合唱'🎵");
    assert_eq!(access(&path, "index", None, None).unwrap(), "目录");
    std::fs::remove_file(path).unwrap();
}
