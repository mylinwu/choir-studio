use base64::{engine::general_purpose::STANDARD, Engine};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{ipc::InvokeBody, AppHandle, Emitter};

static ACTIVE: Mutex<Option<(String, Arc<AtomicBool>)>> = Mutex::new(None);

const INVALID: &str = "识谱图片数据格式无效";
const TOO_LARGE: &str = "图片数据超过 64 MB，请分段导入";

fn decode_packet(body: &InvokeBody, limit: usize) -> Result<Vec<u8>, &'static str> {
    match body {
        InvokeBody::Raw(bytes) => {
            if bytes.len() > limit {
                return Err(TOO_LARGE);
            }
            Ok(bytes.clone())
        }
        // Tauri also uses JSON arrays when desktop binary IPC falls back to postMessage.
        InvokeBody::Json(serde_json::Value::Array(bytes)) => {
            if bytes.len() > limit {
                return Err(TOO_LARGE);
            }
            bytes
                .iter()
                .map(|value| {
                    value
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or(INVALID)
                })
                .collect()
        }
        InvokeBody::Json(data) => {
            let encoded = data
                .get("packetBase64")
                .and_then(|v| v.as_str())
                .ok_or(INVALID)?;
            if encoded.len() > limit.div_ceil(3) * 4 {
                return Err(TOO_LARGE);
            }
            let bytes = STANDARD.decode(encoded).map_err(|_| INVALID)?;
            // One Base64 quartet can represent one, two or three bytes.
            if bytes.len() > limit {
                return Err(TOO_LARGE);
            }
            Ok(bytes)
        }
    }
}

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
    let packet = decode_packet(request.body(), 64 * 1024 * 1024)?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn scan_transports_preserve_bytes_and_enforce_the_decoded_limit() {
        let packet = vec![0, 127, 128, 255, 42];
        for body in [
            InvokeBody::Raw(packet.clone()),
            InvokeBody::Json(json!(packet)),
            InvokeBody::Json(json!({"packetBase64": STANDARD.encode(&packet)})),
        ] {
            assert_eq!(decode_packet(&body, 5).unwrap(), packet);
            assert_eq!(decode_packet(&body, 4), Err(TOO_LARGE));
            assert_eq!(decode_packet(&body, 3), Err(TOO_LARGE));
        }
    }

    #[test]
    fn malformed_transport_is_not_reported_as_oversized() {
        for value in [
            json!([-1]),
            json!([256]),
            json!([1.5]),
            json!(["1"]),
            json!({}),
            json!({"packetBase64":"!"}),
        ] {
            assert_eq!(decode_packet(&InvokeBody::Json(value), 64), Err(INVALID));
        }
    }
}
