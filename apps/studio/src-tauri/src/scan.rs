use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{ipc::InvokeBody, AppHandle, Emitter};

static ACTIVE: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

#[tauri::command]
pub fn cancel_scan(id: String) {
    if let Some((job, cancel)) = ACTIVE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        if *job == id {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command]
pub async fn scan_score(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<serde_json::Value, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_owned()
    };
    let id = header("x-job");
    let mode = header("x-mode");
    let packet = match request.body() {
        InvokeBody::Raw(data) if data.len() <= 64 * 1024 * 1024 => data.clone(),
        _ => return Err("图片数据过大，请分段导入".into()),
    };
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        if active.is_some() {
            return Err("上一份谱面仍在处理，请稍后重试".into());
        }
        *active = Some((id.clone(), cancel.clone()));
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        choir_scan::scan(
            &packet,
            &mode,
            cfg!(mobile),
            &cancel,
            |done, total, stage| {
                let _ = app.emit(
                    "scan-progress",
                    serde_json::json!({
                        "id": id, "done": done, "total": total, "stage": stage
                    }),
                );
            },
        )
    })
    .await;
    *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    let output = result.map_err(|_| "识谱失败，请尝试分段导入或更换谱种")??;
    Ok(serde_json::json!({
        "xml": output.xml, "numbered": output.numbered,
        "missingPages": output.missing_pages, "defaultMeter": output.default_meter
    }))
}
