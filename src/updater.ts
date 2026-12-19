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

export function startUpdater() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  const run = async () => {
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
