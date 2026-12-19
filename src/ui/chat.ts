import { marked } from "marked";
import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { applyOps } from "../store";
import { findCandidates } from "../ai/keywords";
import { SYSTEM_PROMPT, buildUserTurn } from "../ai/prompts";
import { complete, extractJson, type ChatTurn } from "../ai/providers";
import type { Op } from "../types";

/** Главный чат: сюда скармливаются материалы, ИИ возвращает операции над картой. */
export function renderChat(root: HTMLElement, app: App) {
  root.innerHTML = `
    <div class="chat-log"></div>
    <div class="chat-input">
      <textarea rows="4" placeholder="${esc(t("chat_ph"))}"></textarea>
      <div class="row">
        <label class="btn ghost">📎 ${t("attach")}<input type="file" accept=".txt,.md,.markdown,.csv,.json,.tex" multiple hidden></label>
        <span class="hint"></span>
        <button class="btn primary send">${t("send")}</button>
      </div>
    </div>`;
  const log = root.querySelector<HTMLDivElement>(".chat-log")!;
  const ta = root.querySelector<HTMLTextAreaElement>("textarea")!;
  const hint = root.querySelector<HTMLSpanElement>(".hint")!;
  const sendBtn = root.querySelector<HTMLButtonElement>(".send")!;
  const fileIn = root.querySelector<HTMLInputElement>("input[type=file]")!;
  let attached: { name: string; text: string }[] = [];

  const draw = () => {
    if (!app.vault.chat.length) {
      log.innerHTML = `<div class="chat-empty">${esc(t("chat_empty"))}</div>`;
      return;
    }
    log.innerHTML = app.vault.chat
      .filter((m) => m.role !== "system")
      .map((m) => `<div class="msg ${m.role}">${m.role === "assistant" ? marked.parse(m.content) : esc(m.content).replace(/\n/g, "<br>")}</div>`)
      .join("");
    log.scrollTop = log.scrollHeight;
  };
  draw();

  const updateHint = () => {
    const c = findCandidates(ta.value + "\n" + attached.map((a) => a.text).join("\n"));
    const files = attached.length ? `📄 ${attached.map((a) => a.name).join(", ")} · ` : "";
    hint.textContent = files + (c.length ? `🔗 ${c.length} кандидат(ов) на связи по ключевым словам` : "");
  };
  ta.addEventListener("input", updateHint);
  fileIn.addEventListener("change", async () => {
    for (const f of Array.from(fileIn.files ?? [])) attached.push({ name: f.name, text: await f.text() });
    fileIn.value = "";
    updateHint();
  });

  const send = async () => {
    const typed = ta.value.trim();
    if (!typed && !attached.length) return;
    const material = [typed, ...attached.map((a) => `--- Datei: ${a.name} ---\n${a.text}`)].filter(Boolean).join("\n\n");
    const shown = typed + (attached.length ? `\n📄 ${attached.map((a) => a.name).join(", ")}` : "");
    app.vault.chat.push({ role: "user", content: shown, at: new Date().toISOString() });
    ta.value = "";
    attached = [];
    updateHint();
    draw();
    sendBtn.disabled = true;
    const pending = document.createElement("div");
    pending.className = "msg assistant pending";
    pending.textContent = t("thinking");
    log.appendChild(pending);
    log.scrollTop = log.scrollHeight;

    try {
      const candidates = findCandidates(material);
      // Короткая история: последние реплики без материалов, плюс текущая с картой.
      const history: ChatTurn[] = app.vault.chat
        .filter((m) => m.role !== "system")
        .slice(-7, -1)
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 1500) }));
      while (history.length && history[0].role !== "user") history.shift();
      const turns: ChatTurn[] = [...history, { role: "user", content: buildUserTurn(material, app.vault, candidates) }];
      const out = await complete(app.settings, SYSTEM_PROMPT, turns, 16000);
      let reply = out;
      let changes: string[] = [];
      try {
        const j = extractJson<{ reply?: string; ops?: Op[] }>(out);
        changes = applyOps(app.vault, j.ops ?? []);
        reply = j.reply ?? "";
      } catch {
        /* модель ответила текстом — просто показываем */
      }
      const tail = changes.length ? `\n\n<details><summary>Изменения карты: ${changes.length}</summary>\n\n${changes.map((c) => `- ${c}`).join("\n")}\n</details>` : "";
      app.vault.chat.push({ role: "assistant", content: reply + tail, at: new Date().toISOString() });
      await app.persist();
      app.rerender();
    } catch (e) {
      app.vault.chat.push({ role: "assistant", content: `⚠ ${(e as Error).message}`, at: new Date().toISOString() });
      await app.persist();
    } finally {
      sendBtn.disabled = false;
      draw();
    }
  };
  sendBtn.addEventListener("click", send);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
  });
}
