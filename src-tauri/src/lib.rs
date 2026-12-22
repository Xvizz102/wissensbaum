use std::{collections::HashMap, fs, path::PathBuf, time::UNIX_EPOCH};
use tauri::{AppHandle, Manager};

mod updater;

/// Где лежит карта. Переопределяется переменной WISSENSBAUM_VAULT —
/// той же, что читает MCP-сервер, чтобы приложение и агент работали с одним файлом.
fn vault_file(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(p) = std::env::var("WISSENSBAUM_VAULT") {
        return Ok(PathBuf::from(p));
    }
    Ok(data_dir(app)?.join("vault.json"))
}

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("settings.json"))
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn read_opt(p: PathBuf) -> Result<Option<String>, String> {
    if !p.exists() {
        return Ok(None);
    }
    fs::read_to_string(p).map(Some).map_err(|e| e.to_string())
}

/// Атомарная запись: сначала во временный файл, потом rename.
fn write_atomic(p: PathBuf, contents: &str) -> Result<(), String> {
    if let Some(dir) = p.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_vault(app: AppHandle) -> Result<Option<String>, String> {
    read_opt(vault_file(&app)?)
}

#[tauri::command]
fn write_vault(app: AppHandle, contents: String) -> Result<(), String> {
    write_atomic(vault_file(&app)?, &contents)
}

#[tauri::command]
fn vault_path(app: AppHandle) -> Result<String, String> {
    Ok(vault_file(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn vault_mtime(app: AppHandle) -> Result<u64, String> {
    let p = vault_file(&app)?;
    let Ok(meta) = fs::metadata(p) else { return Ok(0) };
    let t = meta.modified().map_err(|e| e.to_string())?;
    Ok(t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0))
}

#[tauri::command]
fn read_settings(app: AppHandle) -> Result<Option<String>, String> {
    read_opt(settings_file(&app)?)
}

#[tauri::command]
fn write_settings(app: AppHandle, contents: String) -> Result<(), String> {
    write_atomic(settings_file(&app)?, &contents)
}

#[derive(serde::Serialize)]
struct HttpResp {
    status: u16,
    body: String,
}

/// Запросы к ИИ идут из Rust: так нет CORS и ключ не светится в веб-контексте.
#[tauri::command]
async fn http_post_json(url: String, headers: HashMap<String, String>, body: String) -> Result<HttpResp, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.post(&url).header("content-type", "application/json").body(body);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let body = resp.text().await.map_err(|e| e.to_string())?;
    Ok(HttpResp { status, body })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(updater::Pending::default())
        .invoke_handler(tauri::generate_handler![
            updater::check_update,
            updater::download_update,
            updater::restart_to_update,
            updater::open_url,
            updater::update_status,
            read_vault,
            write_vault,
            vault_path,
            vault_mtime,
            read_settings,
            write_settings,
            http_post_json
        ])
        .build(tauri::generate_context!())
        .expect("error while building Wissensbaum")
        .run(|app, event| {
            // Скачанное обновление ставится тихо при закрытии приложения.
            if let tauri::RunEvent::Exit = event {
                updater::apply(app, false);
            }
        });
}
