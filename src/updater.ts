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
    bar.innerHTML = `✔ Обновлено до ${esc(st.current)}`;
    setTimeout(() => bar.remove(), 4000);
    return true;
  }
  bar.innerHTML = `Не получилось обновиться до ${esc(st.expected)} автоматически (сейчас ${esc(st.current)}). <button class="btn primary small">Скачать вручную</button> <button class="btn ghost small x">✕</button>`;
  bar.querySelector(".primary")!.addEventListener("click", () => invoke("open_url", { url: RELEASES }));
  bar.querySelector(".x")!.addEventListener("click", () => bar.remove());
  return false;
}

export function startUpdater() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  let skipAuto = false;
  setTimeout(async () => {
    try {
      skipAuto = !(await reportLastUpdate());
    } catch {
      /* старая версия бэкенда — без отчёта */
    }
  }, 1500);
  const run = async () => {
    if (skipAuto) return; // не пытаться по кругу, если прошлый раз не вышло
    try {
      const info = await invoke<UpdateInfo>("check_update");
      if (!info.available) return;
      const bar = el("div", "update-bar");
      document.body.appendChild(bar);
      if (!info.self_update) {
        bar.innerHTML = `Вышла версия ${esc(info.latest)} (у тебя ${esc(info.current)}). <button class="btn">Открыть релиз</button> <button class="btn ghost x">✕</button>`;
        bar.querySelector(".btn")!.addEventListener("click", () => invoke("open_url", { url: info.url }));
        bar.querySelector(".x")!.addEventListener("click", () => bar.remove());
        return;
      }
      bar.textContent = `⬇ Скачиваю обновление ${info.latest}…`;
      const ok = await invoke<boolean>("download_update");
      if (!ok) return bar.remove();
      bar.innerHTML = `✔ Обновление ${esc(info.latest)} скачано и встанет при закрытии. <button class="btn primary">Перезапустить сейчас</button> <button class="btn ghost x">✕</button>`;
      bar.querySelector(".primary")!.addEventListener("click", () => invoke("restart_to_update"));
      bar.querySelector(".x")!.addEventListener("click", () => bar.remove());
    } catch (e) {
      console.warn("update check failed", e); // нет сети — молча пробуем позже
    }
  };
  setTimeout(run, 4000);
  setInterval(run, 6 * 60 * 60 * 1000); // и раз в 6 часов, если приложение не закрывают
}
