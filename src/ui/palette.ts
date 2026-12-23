import type { App } from "../app";
import { closeModal, dismissable, el, esc } from "../app";
import { t } from "../i18n";
import { statusOf } from "../progress";

interface Item {
  icon: string;
  label: string;
  sub?: string;
  cls?: string;
  run: () => void;
}

/** Быстрый поиск (Ctrl+K или /): темы и команды, стрелки + Enter, плавный перелёт к звезде. */
export function openPalette(app: App) {
  if (document.querySelector(".palette")) return;
  const wrap = el("div", "palette");
  wrap.innerHTML = `<div class="box">
      <input placeholder="${esc(t("palette_ph"))}" spellcheck="false">
      <ul></ul>
      <div class="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> ${t("pal_move")}</span><span><kbd>Enter</kbd> ${t("pal_open")}</span><span><kbd>Esc</kbd> ${t("close")}</span></div>
    </div>`;
  document.body.appendChild(wrap);
  const input = wrap.querySelector("input")!;
  const ul = wrap.querySelector("ul")!;
  const close = () => closeModal(wrap);
  dismissable(wrap, close);

  const commands: Item[] = [
    { icon: "⤢", label: t("cmd_fit"), run: () => app.map.fit(true) },
    { icon: "⟳", label: t("cmd_review"), run: () => app.nextReview() },
    { icon: "✎", label: t("cmd_chat"), run: () => app.focusChat() },
    { icon: "⚙", label: t("settings"), run: () => app.openSettings() },
    { icon: "?", label: t("shortcuts"), run: () => openShortcuts() },
  ];

  let items: Item[] = [];
  let on = 0;
  const draw = () => {
    const qv = input.value.trim().toLowerCase();
    const v = app.vault;
    const subj = (id: string) => v.subjects.find((s) => s.id === id)?.title ?? "";
    const nodes = v.nodes
      .map((n) => {
        const hay = `${n.title} ${n.keywords.join(" ")} ${subj(n.subjectId)}`.toLowerCase();
        const title = n.title.toLowerCase();
        const score = !qv ? 1 : title.startsWith(qv) ? 3 : title.includes(qv) ? 2 : hay.includes(qv) ? 1 : 0;
        return { n, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.n.title.localeCompare(b.n.title))
      .slice(0, 40)
      .map(({ n }): Item => {
        const st = statusOf(v, n);
        return { icon: n.kind === "chapter" ? "✦" : "·", label: n.title, sub: `${subj(n.subjectId)} · ${t(st)}`, cls: `st-${st}`, run: () => app.select(n.id, true) };
      });
    const cmds = commands.filter((c) => !qv || c.label.toLowerCase().includes(qv));
    items = qv ? [...nodes, ...cmds] : [...cmds, ...nodes];
    on = Math.min(on, Math.max(0, items.length - 1));
    ul.innerHTML = items.length
      ? items.map((it, i) => `<li class="${i === on ? "on" : ""}" data-i="${i}"><span class="ic ${it.cls ?? ""}">${esc(it.icon)}</span>${esc(it.label)}${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ""}</li>`).join("")
      : `<li class="muted">${t("nothing_found")}</li>`;
    ul.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  const pick = (i: number) => {
    const it = items[i];
    if (!it) return;
    close();
    it.run();
  };
  input.addEventListener("input", () => {
    on = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") on = Math.min(on + 1, items.length - 1);
    else if (e.key === "ArrowUp") on = Math.max(on - 1, 0);
    else if (e.key === "Enter") return pick(on);
    else return;
    e.preventDefault();
    draw();
  });
  ul.addEventListener("mousemove", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]");
    if (li && Number(li.dataset.i) !== on) {
      on = Number(li.dataset.i);
      ul.querySelectorAll("li").forEach((x, i) => x.classList.toggle("on", i === on));
    }
  });
  ul.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]");
    if (li) pick(Number(li.dataset.i));
  });
  draw();
  input.focus();
}

/** Шпаргалка по клавишам. */
export function openShortcuts() {
  if (document.querySelector(".modal.keys")) return;
  const m = el("div", "modal keys");
  const rows: [string, string][] = [
    ["<kbd>Ctrl</kbd> <kbd>K</kbd> / <kbd>/</kbd>", t("k_search")],
    ["<kbd>C</kbd>", t("k_chat")],
    ["<kbd>R</kbd>", t("k_review")],
    ["<kbd>Ctrl</kbd> <kbd>B</kbd>", t("k_panel")],
    ["<kbd>Ctrl</kbd> <kbd>,</kbd>", t("settings")],
    ["<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd>", t("k_move")],
    ["<kbd>+</kbd> <kbd>−</kbd> / " + t("k_wheel"), t("k_zoom")],
    ["<kbd>0</kbd>", t("cmd_fit")],
    [t("k_dblclick"), t("k_dbl")],
    ["<kbd>Esc</kbd>", t("k_esc")],
    ["<kbd>Enter</kbd> / <kbd>Shift</kbd> <kbd>Enter</kbd>", t("k_enter")],
  ];
  m.innerHTML = `<div class="sheet" style="width:min(520px,94vw)">
      <header><h2>${t("shortcuts")}</h2><button class="btn ghost x">✕</button></header>
      <div class="keys-grid">${rows.map(([k, d]) => `<div>${k}</div><div>${esc(d)}</div>`).join("")}</div>
    </div>`;
  document.body.appendChild(m);
  m.querySelector(".x")!.addEventListener("click", () => closeModal(m));
  dismissable(m);
}
