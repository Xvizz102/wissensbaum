//! Автообновление из GitHub Releases.
//! При запуске фронтенд спрашивает check_update; если вышла новая версия —
//! download_update качает её в фоне. Применяется само при закрытии приложения
//! или сразу по кнопке «Перезапустить» (restart_to_update).
//!
//! Windows: скачивается NSIS-установщик и тихо (/S) ставится поверх.
//! Linux AppImage: новый файл подменяет текущий (Linux это позволяет на лету).
//! Linux .deb/.rpm: самообновление без root невозможно — показываем ссылку на релиз.

use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};

const REPO: &str = "Xvizz102/wissensbaum";

#[derive(Default)]
pub struct Pending(pub Mutex<Option<PathBuf>>, pub Mutex<Option<String>>);

#[derive(serde::Serialize)]
pub struct UpdateInfo {
    current: String,
    latest: String,
    available: bool,
    /// Можно ли обновиться самому (иначе — только ссылка на релиз).
    self_update: bool,
    url: String,
    notes: String,
}

fn parse(v: &str) -> Vec<u64> {
    v.trim_start_matches('v').split(['.', '-']).map(|p| p.parse().unwrap_or(0)).collect()
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("wissensbaum-updater")
        .timeout(std::time::Duration::from_secs(900))
        .build()
        .map_err(|e| e.to_string())
}

fn appimage() -> Option<PathBuf> {
    if cfg!(target_os = "linux") {
        std::env::var("APPIMAGE").ok().map(PathBuf::from)
    } else {
        None
    }
}

fn can_self_update() -> bool {
    cfg!(windows) || appimage().is_some()
}

async fn latest() -> Result<serde_json::Value, String> {
    let r = client()?
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !r.status().is_success() {
        return Err(format!("GitHub ответил {}", r.status()));
    }
    r.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_update() -> Result<UpdateInfo, String> {
    let rel = latest().await?;
    let tag = rel["tag_name"].as_str().unwrap_or("").to_string();
    let current = env!("CARGO_PKG_VERSION").to_string();
    Ok(UpdateInfo {
        available: !tag.is_empty() && parse(&tag) > parse(&current),
        latest: tag.trim_start_matches('v').to_string(),
        current,
        self_update: can_self_update(),
        url: rel["html_url"].as_str().unwrap_or("").to_string(),
        notes: rel["body"].as_str().unwrap_or("").to_string(),
    })
}

/// Качает обновление. Возвращает true, когда оно готово к применению.
#[tauri::command]
pub async fn download_update(pending: State<'_, Pending>) -> Result<bool, String> {
    if !can_self_update() {
        return Ok(false);
    }
    let rel = latest().await?;
    // Если стоит MSI-версия (Program Files) — обновляем тоже через MSI, иначе NSIS.
    let in_program_files = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_lowercase().contains("program files"))
        .unwrap_or(false);
    let suffix = if cfg!(windows) {
        if in_program_files { ".msi" } else { "-setup.exe" }
    } else {
        ".AppImage"
    };
    let asset = rel["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(suffix))))
        .ok_or("в релизе нет подходящего файла")?;
    let url = asset["browser_download_url"].as_str().ok_or("нет ссылки")?;
    let name = asset["name"].as_str().unwrap_or("update");
    let bytes = client()?.get(url).send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;
    // Обрезанный файл не должен заменить рабочее приложение.
    if asset["size"].as_u64().is_some_and(|s| s != bytes.len() as u64) {
        return Err("файл скачался не полностью".into());
    }

    let path = if let Some(cur) = appimage() {
        // Пишем рядом и атомарно подменяем: запущенная копия продолжит работать,
        // следующий запуск — уже новая версия.
        let tmp = cur.with_extension("new");
        std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        }
        std::fs::rename(&tmp, &cur).map_err(|e| e.to_string())?;
        // Установщик хранит версию рядом — обновим, чтобы он не качал то же самое.
        if let Some(dir) = cur.parent() {
            let vf = dir.join("version");
            if vf.exists() {
                let _ = std::fs::write(vf, rel["tag_name"].as_str().unwrap_or(""));
            }
        }
        cur
    } else {
        let p = std::env::temp_dir().join(name);
        std::fs::write(&p, &bytes).map_err(|e| e.to_string())?;
        p
    };
    *pending.0.lock().unwrap() = Some(path);
    *pending.1.lock().unwrap() = rel["tag_name"].as_str().map(|t| t.trim_start_matches('v').to_string());
    Ok(true)
}

/// Запускает применение обновления. relaunch — открыть приложение снова после установки.
pub fn apply(app: &AppHandle, relaunch: bool) {
    let Some(path) = app.state::<Pending>().0.lock().unwrap().take() else { return };
    // Метка «ждём версию X»: при следующем запуске проверим, что обновление встало.
    let _ = mark_pending(app);
    #[cfg(windows)]
    {
        // Установщик запускаем напрямую, без cmd: раньше путь в кавычках ломался
        // при передаче через `cmd /C`, и установка молча не происходила.
        // /S — тихо, /UPDATE — поверх текущей версии без удаления, /R — открыть приложение после.
        // Запущенное приложение установщик закрывает сам.
        let is_msi = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("msi"));
        let mut cmd = if is_msi {
            let mut c = std::process::Command::new("msiexec");
            c.arg("/i").arg(&path).args(["/passive", "/norestart"]);
            c
        } else {
            let mut c = std::process::Command::new(&path);
            c.args(["/S", "/UPDATE"]);
            if relaunch {
                c.arg("/R");
            }
            c
        };
        if let Err(e) = cmd.spawn() {
            log(app, &format!("не удалось запустить установщик {}: {e}", path.display()));
        } else {
            log(app, &format!("запущен установщик {}", path.display()));
        }
    }
    #[cfg(not(windows))]
    {
        // AppImage уже подменён при скачивании — остаётся только перезапуск.
        if relaunch {
            let _ = std::process::Command::new(&path).spawn();
        }
    }
}

fn data_file(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let d = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&d).ok()?;
    Some(d.join(name))
}

#[cfg_attr(not(windows), allow(dead_code))]
fn log(app: &AppHandle, msg: &str) {
    if let Some(p) = data_file(app, "update.log") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
            let _ = writeln!(f, "{msg}");
        }
    }
}

fn mark_pending(app: &AppHandle) -> Option<()> {
    let v = app.state::<Pending>().1.lock().unwrap().clone()?;
    std::fs::write(data_file(app, "update-pending")?, v).ok()
}

#[derive(serde::Serialize)]
pub struct UpdateStatus {
    current: String,
    /// Версия, которую пытались поставить в прошлый раз (если была).
    expected: Option<String>,
    ok: bool,
}

/// Вызывается при запуске: встало ли прошлое обновление.
#[tauri::command]
pub fn update_status(app: AppHandle) -> UpdateStatus {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let expected = data_file(&app, "update-pending").and_then(|p| {
        let v = std::fs::read_to_string(&p).ok();
        let _ = std::fs::remove_file(p);
        v
    });
    let ok = expected.as_deref().map_or(true, |e| parse(e) <= parse(&current));
    UpdateStatus { current, expected, ok }
}

#[tauri::command]
pub fn restart_to_update(app: AppHandle) {
    apply(&app, true);
    app.exit(0);
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("только https".into());
    }
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&url).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}
