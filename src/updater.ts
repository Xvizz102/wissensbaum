import { t } from "./i18n";
import { el, esc } from "./app";

// Автообновление: при запуске проверяем GitHub Releases, качаем в фоне,
// ставим при закрытии или по кнопке «Перезапустить».

interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  self_update: boolean;
  url: string;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

interface UpdateStatus {
  current: string;
  expected: string | null;
  ok: boolean;
}

const RELEASES = "https://github.com/Xvizz102/wissensbaum/releases/latest";

/** Как прошло прошлое обновление: тост об успехе или честное сообщение о неудаче. */
async function reportLastUpdate() {
  const st = await invoke<UpdateStatus>("update_status");
  document.querySelector(".logo")?.setAttribute("title", `Wissensbaum ${st.current}`);
  if (!st.expected) return true;
  const bar = el("div", "update-bar");
  document.body.appendChild(bar);
  if (st.ok) {
    bar.innerHTML = `${esc(t("up_done", { v: st.current }))}`;
    setTimeout(() => bar.remove(), 4000);
    return true;
  }
  bar.innerHTML = `${esc(t("up_fail", { e: st.expected ?? "", c: st.current }))} <button class="btn primary small">${esc(t("up_manual"))}</button> <button class="btn ghost small x">✕</button>`;
  bar.querySelector(".primary")!.addEventListener("click", () => invoke("open_url", { url: RELEASES }));
  bar.querySelector(".x")!.addEventListener("click", () => bar.remove());
  return false;
}

export function startUpdater() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  let skipAuto = false;
  let offered = ""; // эту версию уже скачали или показали
  setTimeout(async () => {
    try {
      skipAuto = !(await reportLastUpdate());
    } catch {
      /* старая версия бэкенда — без отчёта */
    }
  }, 1500);
  const run = async () => {
    if (skipAuto) return; // не пытаться по кругу, если прошлый раз не вышло
    let bar: HTMLElement | null = null;
    try {
      const info = await invoke<UpdateInfo>("check_update");
      if (!info.available || info.latest === offered) return;
      bar = el("div", "update-bar");
      document.body.appendChild(bar);
      if (!info.self_update) {
        bar.innerHTML = `${esc(t("up_new", { l: info.latest, c: info.current }))} <button class="btn">${esc(t("up_open"))}</button> <button class="btn ghost x">✕</button>`;
        bar.querySelector(".btn")!.addEventListener("click", () => invoke("open_url", { url: info.url }));
        bar.querySelector(".x")!.addEventListener("click", () => bar!.remove());
        offered = info.latest;
        return;
      }
      bar.textContent = t("up_dl", { l: info.latest });
      const ok = await invoke<boolean>("download_update");
      if (!ok) return bar.remove();
      offered = info.latest;
      bar.innerHTML = `${esc(t("up_ready", { l: info.latest }))} <button class="btn primary">${esc(t("up_restart"))}</button> <button class="btn ghost x">✕</button>`;
      bar.querySelector(".primary")!.addEventListener("click", () => invoke("restart_to_update"));
      bar.querySelector(".x")!.addEventListener("click", () => bar!.remove());
    } catch (e) {
      bar?.remove(); // не оставлять вечное «скачиваю»
      console.warn("update check failed", e); // нет сети — молча пробуем позже
    }
  };
  setTimeout(run, 4000);
  setInterval(run, 6 * 60 * 60 * 1000); // и раз в 6 часов, если приложение не закрывают
}
