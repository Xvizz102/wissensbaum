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
pub struct Pending(pub Mutex<Option<PathBuf>>);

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
    let suffix = if cfg!(windows) { "-setup.exe" } else { ".AppImage" };
    let asset = rel["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(suffix))))
        .ok_or("в релизе нет подходящего файла")?;
    let url = asset["browser_download_url"].as_str().ok_or("нет ссылки")?;
    let name = asset["name"].as_str().unwrap_or("update");
    let bytes = client()?.get(url).send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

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
    Ok(true)
}

/// Запускает применение обновления. relaunch — открыть приложение снова после установки.
pub fn apply(app: &AppHandle, relaunch: bool) {
    let Some(path) = app.state::<Pending>().0.lock().unwrap().take() else { return };
    let exe = std::env::current_exe().ok();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED: u32 = 0x0000_0008 | 0x0800_0000; // DETACHED_PROCESS | CREATE_NO_WINDOW
        // Ждём, пока приложение закроется, тихо ставим, при необходимости запускаем заново.
        let mut script = format!("timeout /t 2 /nobreak >nul & \"{}\" /S", path.display());
        if relaunch {
            if let Some(exe) = &exe {
                script.push_str(&format!(" & start \"\" \"{}\"", exe.display()));
            }
        }
        let _ = std::process::Command::new("cmd").args(["/C", &script]).creation_flags(DETACHED).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = exe;
        // AppImage уже подменён при скачивании — остаётся только перезапуск.
        if relaunch {
            let _ = std::process::Command::new(&path).spawn();
        }
    }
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
