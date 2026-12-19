import type { App } from "../app";
import { el, esc } from "../app";
import { setLang, t } from "../i18n";
import { emptyVault, saveSettings, vaultPath } from "../store";
import { demoVault } from "../demo";
import type { Settings } from "../types";

export async function openSettings(app: App, onLang: () => void) {
  const s = app.settings;
  const path = await vaultPath();
  const modal = el("div", "modal");
  const mcpJson = JSON.stringify(
    { mcpServers: { wissensbaum: { command: "node", args: ["<путь-к-репо>/mcp-server/index.mjs"], env: { WISSENSBAUM_VAULT: path } } } },
    null,
    2,
  );
  modal.innerHTML = `
    <div class="sheet settings">
      <header><h2>⚙ ${t("settings")}</h2><button class="btn ghost x">✕</button></header>
      <form>
        <label>${t("lang")}
          <select name="lang">${["ru", "de", "en"].map((l) => `<option ${s.lang === l ? "selected" : ""}>${l}</option>`).join("")}</select>
        </label>
        <label>${t("provider")}
          <select name="provider">
            <option value="none" ${s.provider === "none" ? "selected" : ""}>${t("none")}</option>
            <option value="anthropic" ${s.provider === "anthropic" ? "selected" : ""}>Claude (Anthropic API)</option>
            <option value="openai" ${s.provider === "openai" ? "selected" : ""}>OpenAI-совместимый (OpenAI, OpenRouter, Ollama, LM Studio…)</option>
          </select>
        </label>
        <fieldset class="prov p-anthropic">
          <legend>Claude</legend>
          <label>${t("api_key")}<input name="a_key" type="password" value="${esc(s.anthropic.apiKey)}" placeholder="sk-ant-…"></label>
          <label>${t("model")}<input name="a_model" value="${esc(s.anthropic.model)}"></label>
        </fieldset>
        <fieldset class="prov p-openai">
          <legend>OpenAI-совместимый</legend>
          <label>${t("base_url")}<input name="o_url" value="${esc(s.openai.baseUrl)}" placeholder="http://localhost:11434/v1 для Ollama"></label>
          <label>${t("api_key")}<input name="o_key" type="password" value="${esc(s.openai.apiKey)}"></label>
          <label>${t("model")}<input name="o_model" value="${esc(s.openai.model)}"></label>
        </fieldset>
        <label>${t("first_review")}<input name="review" type="number" min="1" value="${s.firstReviewDays}"></label>
        <details>
          <summary>🔌 ${t("mcp_title")}</summary>
          <p class="muted">Агент (Claude Desktop, Claude Code, Cursor…) сам строит карту через MCP-сервер из папки <code>mcp-server/</code>. Приложение подхватит изменения файла автоматически. Конфиг для клиента:</p>
          <pre>${esc(mcpJson)}</pre>
        </details>
        <div class="muted">${t("vault")}: <code>${esc(path)}</code></div>
        <footer>
          <button type="button" class="btn ghost" data-a="export">${t("export")}</button>
          <button type="button" class="btn ghost" data-a="demo">${t("demo")}</button>
          <button type="button" class="btn danger" data-a="clear">${t("clear")}</button>
          <button class="btn primary" type="submit">${t("save")}</button>
        </footer>
      </form>
    </div>`;
  document.body.appendChild(modal);
  const form = modal.querySelector("form")!;
  const sync = () => {
    const p = (form.elements.namedItem("provider") as HTMLSelectElement).value;
    modal.querySelectorAll<HTMLElement>(".prov").forEach((f) => (f.style.display = f.classList.contains(`p-${p}`) ? "" : "none"));
  };
  sync();
  form.provider.addEventListener("change", sync);
  modal.querySelector(".x")!.addEventListener("click", () => modal.remove());

  modal.querySelector('[data-a="export"]')!.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(app.vault, null, 2)], { type: "application/json" });
    const a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = "wissensbaum.json";
    a.click();
  });
  modal.querySelector('[data-a="demo"]')!.addEventListener("click", async () => {
    app.vault = demoVault();
    await app.persist();
    app.rerender();
    modal.remove();
  });
  modal.querySelector('[data-a="clear"]')!.addEventListener("click", async () => {
    app.vault = emptyVault();
    await app.persist();
    app.selected = null;
    app.rerender();
    modal.remove();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const next: Settings = {
      lang: g("lang") as Settings["lang"],
      provider: g("provider") as Settings["provider"],
      anthropic: { apiKey: g("a_key"), model: g("a_model") || "claude-sonnet-5-5" },
      openai: { apiKey: g("o_key"), model: g("o_model"), baseUrl: g("o_url") || "https://api.openai.com/v1" },
      firstReviewDays: Math.max(1, Number(g("review")) || 3),
    };
    app.settings = next;
    await saveSettings(next);
    setLang(next.lang);
    modal.remove();
    onLang();
  });
}
