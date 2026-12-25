import { marked } from "marked";
import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { applyOps } from "../store";
import { findCandidates } from "../ai/keywords";
import { SYSTEM_PROMPT, buildUserTurn } from "../ai/prompts";
import { complete, extractJson, type ChatTurn } from "../ai/providers";
import type { Op, Vault } from "../types";
import { clean } from "../md";

/** Откат правок ИИ возвращает только материал. Пройденное после них (тесты, задачи, ответы) остаётся. */
export function undoContent(now: Vault, before: Vault): Vault {
  const nodes = before.nodes.map((n) => {
    const cur = now.nodes.find((x) => x.id === n.id);
    return cur ? { ...n, masteredAt: cur.masteredAt, reviewIntervalDays: cur.reviewIntervalDays, weak: cur.weak } : n;
  });
  return { ...now, subjects: before.subjects, nodes, edges: before.edges, tests: before.tests };
}

/** Главный чат: сюда скармливаются материалы, ИИ возвращает операции над картой. */
export function renderChat(root: HTMLElement, app: App) {
  root.innerHTML = `
    <div class="chat-log"></div>
    <div class="chat-input">
      <textarea rows="2" placeholder="${esc(t("chat_ph"))}"></textarea>
      <div class="row">
        <label class="btn ghost small" title="${esc(t("drop_hint"))}">📎 ${t("attach")}<input type="file" accept=".txt,.md,.markdown,.csv,.json,.tex" multiple hidden></label>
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
    const msgs = app.vault.chat.filter((m) => m.role !== "system");
    log.innerHTML = msgs
      .map((m, i) => {
        const body = m.role === "assistant" ? clean(marked.parse(m.content) as string) : esc(m.content).replace(/\n/g, "<br>");
        const undo = app.undo && i === msgs.length - 1 && m.role === "assistant" ? `<div class="undo"><button class="btn small ghost" data-undo>↶ ${esc(t("undo"))}</button></div>` : "";
        return `<div class="msg ${m.role}">${body}${undo}</div>`;
      })
      .join("");
    log.querySelector("[data-undo]")?.addEventListener("click", async () => {
      if (!app.undo) return;
      app.vault = undoContent(app.vault, JSON.parse(app.undo.snapshot));
      app.undo = null;
      await app.persist();
      app.rerender();
      draw();
      app.toast(t("undone"));
    });
    log.scrollTop = log.scrollHeight;
  };
  draw();

  const updateHint = () => {
    const c = findCandidates(ta.value + "\n" + attached.map((a) => a.text).join("\n"));
    const files = attached.length ? `📄 ${attached.map((a) => a.name).join(", ")} · ` : "";
    hint.textContent = files + (c.length ? `🔗 ${c.length} ${t("link_cands")}` : "");
  };
  // Поле ввода растёт вместе с текстом.
  const grow = () => {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight + 2, 240) + "px";
  };
  ta.addEventListener("input", () => {
    grow();
    updateHint();
  });
  const addFiles = async (files: File[]) => {
    for (const f of files) attached.push({ name: f.name, text: await f.text() });
    updateHint();
    ta.focus();
  };
  fileIn.addEventListener("change", async () => {
    await addFiles(Array.from(fileIn.files ?? []));
    fileIn.value = "";
  });
  // Файлы можно просто перетащить в чат.
  let depth = 0;
  root.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    depth++;
    root.classList.add("drop");
  });
  root.addEventListener("dragleave", () => {
    if (--depth <= 0) root.classList.remove("drop");
  });
  root.addEventListener("dragover", (e) => e.preventDefault());
  root.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    root.classList.remove("drop");
    addFiles(Array.from(e.dataTransfer?.files ?? []).filter((f) => /\.(txt|md|markdown|csv|json|tex)$/i.test(f.name) || f.type.startsWith("text/")));
  });

  const send = async () => {
    const typed = ta.value.trim();
    if (!typed && !attached.length) return;
    const material = [typed, ...attached.map((a) => `--- Datei: ${a.name} ---\n${a.text}`)].filter(Boolean).join("\n\n");
    const shown = typed + (attached.length ? `\n📄 ${attached.map((a) => a.name).join(", ")}` : "");
    app.vault.chat.push({ role: "user", content: shown, at: new Date().toISOString() });
    ta.value = "";
    grow();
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
        const { chat: _c, ...rest } = app.vault;
        const snapshot = JSON.stringify(rest);
        changes = applyOps(app.vault, j.ops ?? []);
        if (changes.length) app.undo = { snapshot, label: reply };
        reply = j.reply ?? "";
      } catch {
        /* модель ответила текстом — просто показываем */
      }
      const tail = changes.length ? `\n\n<details><summary>${t("map_changes")}: ${changes.length}</summary>\n\n${changes.map((c) => `- ${c}`).join("\n")}\n</details>` : "";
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
  // Enter — отправить, Shift+Enter — новая строка (Ctrl+Enter тоже отправляет).
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
}
