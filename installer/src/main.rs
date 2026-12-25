//! Установщик Wissensbaum.
//! Берёт последний релиз с GitHub, качает сборку под текущую систему и ставит её.
//! Повторный запуск = обновление. Флаг --uninstall (Linux) удаляет приложение.

use std::{
    env, fs,
    io::{self, Read, Write},
    path::PathBuf,
};
#[cfg(windows)]
use std::process::Command;

const REPO: &str = "Xvizz102/wissensbaum";
#[cfg(target_os = "linux")]
const ICON: &[u8] = include_bytes!("../../src-tauri/icons/128x128.png");

type R<T> = Result<T, Box<dyn std::error::Error>>;

struct Asset {
    name: String,
    url: String,
    size: u64,
}

fn main() {
    println!("🌳 Wissensbaum — установщик\n");
    let res = run();
    if let Err(e) = &res {
        eprintln!("\n✘ Ошибка: {e}");
    }
    // На Windows окно консоли закрылось бы сразу — даём прочитать.
    if cfg!(windows) {
        print!("\nНажми Enter, чтобы закрыть…");
        io::stdout().flush().ok();
        let _ = io::stdin().read_line(&mut String::new());
    }
    std::process::exit(if res.is_ok() { 0 } else { 1 });
}

fn run() -> R<()> {
    if env::args().any(|a| a == "--uninstall") {
        return uninstall();
    }
    println!("→ Ищу последний релиз {REPO}…");
    let rel: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .set("User-Agent", "wissensbaum-installer")
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("не удалось получить релиз: {e}"))?
        .into_json()?;
    let tag = rel["tag_name"].as_str().unwrap_or("?").to_string();
    let assets: Vec<Asset> = rel["assets"]
        .as_array()
        .ok_or("в релизе нет файлов")?
        .iter()
        .map(|a| Asset {
            name: a["name"].as_str().unwrap_or_default().to_string(),
            url: a["browser_download_url"].as_str().unwrap_or_default().to_string(),
            size: a["size"].as_u64().unwrap_or(0),
        })
        .collect();
    println!("  найден {tag}");
    install(&tag, &assets)
}

fn pick<'a>(assets: &'a [Asset], suffix: &str) -> R<&'a Asset> {
    assets
        .iter()
        .find(|a| a.name.ends_with(suffix))
        .ok_or_else(|| format!("в релизе нет файла *{suffix}").into())
}

/// Качает файл с прогресс-баром.
fn download(a: &Asset, to: &PathBuf) -> R<()> {
    println!("→ Скачиваю {} ({:.1} МБ)", a.name, a.size as f64 / 1_048_576.0);
    let resp = ureq::get(&a.url).set("User-Agent", "wissensbaum-installer").call()?;
    let mut reader = resp.into_reader();
    let tmp = to.with_extension("part");
    let mut f = fs::File::create(&tmp)?;
    let mut buf = vec![0u8; 64 * 1024];
    let mut done: u64 = 0;
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        f.write_all(&buf[..n])?;
        done += n as u64;
        if a.size > 0 {
            let pct = (done * 100 / a.size).min(100);
            let bar = "█".repeat((pct / 4) as usize) + &"░".repeat(25 - (pct / 4) as usize);
            print!("\r  {bar} {pct:>3}%");
            io::stdout().flush().ok();
        }
    }
    println!();
    drop(f);
    if a.size > 0 && done != a.size {
        let _ = fs::remove_file(&tmp);
        return Err("файл скачался не полностью, запусти ещё раз".into());
    }
    fs::rename(tmp, to)?;
    Ok(())
}

#[cfg(windows)]
fn install(tag: &str, assets: &[Asset]) -> R<()> {
    let a = pick(assets, "-setup.exe")?;
    let path = env::temp_dir().join(&a.name);
    download(a, &path)?;
    println!("→ Запускаю установку {tag}…");
    let st = Command::new(&path).status()?;
    if !st.success() {
        return Err("установка прервана".into());
    }
    println!("✔ Готово. Wissensbaum в меню «Пуск».");
    Ok(())
}

#[cfg(target_os = "linux")]
fn dirs() -> R<(PathBuf, PathBuf, PathBuf)> {
    let home = PathBuf::from(env::var("HOME")?);
    let data = env::var("XDG_DATA_HOME").map(PathBuf::from).unwrap_or(home.join(".local/share"));
    Ok((data.join("wissensbaum"), data.join("applications"), home.join(".local/bin")))
}

#[cfg(target_os = "linux")]
fn install(tag: &str, assets: &[Asset]) -> R<()> {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let (app, apps, bin) = dirs()?;
    fs::create_dir_all(&app)?;
    let ver_file = app.join("version");
    let exe = app.join("Wissensbaum.AppImage");
    if fs::read_to_string(&ver_file).ok().as_deref() == Some(tag) && exe.exists() {
        println!("✔ Уже стоит последняя версия {tag}. Запуск: wissensbaum");
        return Ok(());
    }
    let a = pick(assets, ".AppImage")?;
    download(a, &exe)?;
    fs::set_permissions(&exe, fs::Permissions::from_mode(0o755))?;
    fs::write(app.join("icon.png"), ICON)?;
    fs::write(&ver_file, tag)?;

    fs::create_dir_all(&bin)?;
    let link = bin.join("wissensbaum");
    let _ = fs::remove_file(&link);
    symlink(&exe, &link)?;

    fs::create_dir_all(&apps)?;
    fs::write(
        apps.join("wissensbaum.desktop"),
        format!(
            "[Desktop Entry]\nType=Application\nName=Wissensbaum\nComment=Карта знаний с деревом прокачки\nExec=\"{}\" %U\nIcon={}\nCategories=Education;\nTerminal=false\n",
            exe.display(),
            app.join("icon.png").display()
        ),
    )?;
    println!("✔ Установлен {tag}.");
    println!("  Запуск: из меню приложений или командой `wissensbaum`.");
    println!("  Обновить: запусти установщик ещё раз. Удалить: --uninstall");
    if !env::var("PATH").unwrap_or_default().split(':').any(|p| PathBuf::from(p) == bin) {
        println!("  (папки {} нет в PATH — команда заработает после перелогина)", bin.display());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn uninstall() -> R<()> {
    let (app, apps, bin) = dirs()?;
    let _ = fs::remove_file(bin.join("wissensbaum"));
    let _ = fs::remove_file(apps.join("wissensbaum.desktop"));
    let _ = fs::remove_dir_all(&app);
    println!("✔ Wissensbaum удалён. Карта знаний осталась в ~/.local/share/app.wissensbaum.desktop");
    Ok(())
}

#[cfg(windows)]
fn uninstall() -> R<()> {
    Err("на Windows удаляй через «Параметры → Приложения»".into())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn install(_: &str, _: &[Asset]) -> R<()> {
    Err("поддерживаются только Windows и Linux".into())
}
#[cfg(not(any(windows, target_os = "linux")))]
fn uninstall() -> R<()> {
    Err("поддерживаются только Windows и Linux".into())
}
