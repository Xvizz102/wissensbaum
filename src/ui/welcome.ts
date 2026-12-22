import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";

/** Приветствие на пустой карте: три шага и кнопки, которые сразу ведут куда нужно. */
export function renderWelcome(slot: HTMLElement, app: App) {
  if (app.vault.nodes.length) {
    slot.innerHTML = "";
    return;
  }
  const aiOn = app.settings.provider !== "none";
  const hasChat = app.vault.chat.some((m) => m.role === "user");
  slot.innerHTML = `
    <div class="welcome">
      <h2>${esc(t("w_title"))}</h2>
      <p>${esc(t("w_sub"))}</p>
      <div class="step ${aiOn ? "done" : ""}">
        <div class="n">${aiOn ? "✓" : "1"}</div>
        <div><b>${esc(t("w1"))}</b><span>${esc(t("w1s"))}</span></div>
        <button class="btn ${aiOn ? "ghost" : "primary"} small" data-w="ai">${aiOn ? esc(t("w_change")) : esc(t("w_connect"))}</button>
      </div>
      <div class="step ${hasChat ? "done" : ""}">
        <div class="n">${hasChat ? "✓" : "2"}</div>
        <div><b>${esc(t("w2"))}</b><span>${esc(t("w2s"))}</span></div>
        <button class="btn ${aiOn ? "primary" : ""} small" data-w="chat">${esc(t("w_open_chat"))}</button>
      </div>
      <div class="step">
        <div class="n">3</div>
        <div><b>${esc(t("w3"))}</b><span>${esc(t("w3s"))}</span></div>
        <span></span>
      </div>
      <div class="alt">${esc(t("w_alt"))} <a data-w="demo">${esc(t("w_demo"))}</a></div>
    </div>`;
  slot.querySelector('[data-w="ai"]')!.addEventListener("click", app.openSettings);
  slot.querySelector('[data-w="chat"]')!.addEventListener("click", app.focusChat);
  slot.querySelector('[data-w="demo"]')!.addEventListener("click", () => app.loadDemo());
}
