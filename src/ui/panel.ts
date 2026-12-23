import { md } from "../md";
import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { chapterTestReady, childrenOf, descendantsOf, prereqsOf, statusOf, testFor } from "../progress";
import { openTest } from "./testRunner";
import { complete, extractJson } from "../ai/providers";
import { SYSTEM_PROMPT, buildUserTurn } from "../ai/prompts";
import { applyOps } from "../store";
import type { KNode, Op } from "../types";

/** Карточка выбранного узла: что нужно, что открывает, где используется, тесты. */
export function renderPanel(root: HTMLElement, app: App) {
  const v = app.vault;
  const n = v.nodes.find((x) => x.id === app.selected);
  if (!n) {
    root.innerHTML = `<div class="empty">${t("empty_node")}</div>`;
    return;
  }
  const subj = v.subjects.find((s) => s.id === n.subjectId);
  const st = statusOf(v, n);
  const pre = prereqsOf(v, n.id);
  const unlocks = v.edges.filter((e) => e.type === "prereq" && e.from === n.id).map((e) => byId(app, e.to)).filter(Boolean) as KNode[];
  const links = v.edges.filter((e) => e.type === "link" && (e.from === n.id || e.to === n.id));
  const kids = childrenOf(v, n.id);
  const test = testFor(v, n.id);
  const lastAttempt = test ? [...v.attempts].reverse().find((a) => a.testId === test.id) : undefined;

  const chip = (x: KNode) => `<a class="chip st-${statusOf(v, x)}" data-go="${esc(x.id)}">${esc(x.title)}</a>`;

  let action = "";
  if (n.kind === "chapter") {
    const ready = chapterTestReady(v, n);
    if (test) action = ready || st === "mastered" || st === "rusty"
      ? `<button class="btn primary" data-act="test">${st === "rusty" ? t("review") : t("chapter_test")}</button>`
      : `<div class="hint">${t("chapter_not_ready")} (${descendantsOf(v, n.id).filter((d) => d.masteredAt).length}/${descendantsOf(v, n.id).length})</div>`;
  } else if (st === "locked") action = `<div class="hint">🔒 ${t("locked_hint")}</div>`;
  else if (test) action = `<button class="btn primary" data-act="test">${st === "mastered" || st === "rusty" ? t("review") : t("take_test")}</button>`;
  if (!test) action += `<div class="hint">${t("no_test")}</div><button class="btn" data-act="gen">✨ ${t("gen_test")}</button>`;

  root.innerHTML = `
    <div class="node-head" style="--c:${subj?.color ?? "#888"}">
      <div class="subj">${esc(subj?.title)} · ${n.kind === "chapter" ? t("kind_chapter") : t("kind_topic")}</div>
      <h2>${esc(n.title)}</h2>
      <span class="badge st-${st}">${t(st)}</span>
      ${n.reviewIntervalDays && n.masteredAt ? `<span class="muted">${t("review_every", { n: n.reviewIntervalDays })}</span>` : ""}
      ${lastAttempt ? `<span class="muted">${t("last_test")}: ${Math.round(lastAttempt.score * 100)}%</span>` : ""}
    </div>
    <div class="actions"><button class="btn primary" data-act="open">${n.kind === "chapter" ? t("open_chapter") : t("open_lesson")}</button>${action}</div>
    ${n.summary ? `<p class="summary">${esc(n.summary)}</p>` : ""}
    ${n.content ? `<div class="content">${md(n.content)}</div>` : ""}
    ${pre.length ? `<h4>${t("needs")}</h4><div class="chips">${pre.map(chip).join("")}</div>` : ""}
    ${kids.length ? `<h4>${t("branches")}</h4><div class="chips">${kids.map(chip).join("")}</div>` : ""}
    ${unlocks.length ? `<h4>${t("unlocks")}</h4><div class="chips">${unlocks.map(chip).join("")}</div>` : ""}
    ${links.length ? `<h4>${t("links")}</h4>${links.map((e) => {
      const other = byId(app, e.from === n.id ? e.to : e.from);
      const os = v.subjects.find((s) => s.id === other?.subjectId);
      return other ? `<div class="link-row"><span class="dir">${e.from === n.id ? t("used_in") : t("relies_on")}</span> ${chip(other)} <span class="muted">${esc(os?.title)}</span>${e.evidence ? `<blockquote>${esc(e.evidence)}</blockquote>` : ""}</div>` : "";
    }).join("")}` : ""}
    ${n.keywords.length ? `<h4>${t("keywords")}</h4><div class="kw">${n.keywords.map((k) => `<span>${esc(k)}</span>`).join("")}</div>` : ""}
    ${n.sources.length ? `<h4>${t("sources")}</h4><ul>${n.sources.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
  `;

  root.querySelectorAll<HTMLElement>("[data-go]").forEach((a) => a.addEventListener("click", () => app.select(a.dataset.go!, true)));
  root.querySelector('[data-act="open"]')?.addEventListener("click", () => app.openNode(n.id));
  root.querySelector('[data-act="test"]')?.addEventListener("click", () => test && openTest(app, test));
  root.querySelector<HTMLButtonElement>('[data-act="gen"]')?.addEventListener("click", async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    b.textContent = t("thinking");
    try {
      const scope = n.kind === "chapter" ? `итоговый тест главы (scope="chapter") по всем темам: ${descendantsOf(v, n.id).map((d) => d.id).join(", ")}` : `комплексный тест темы (scope="topic")`;
      const ask = `Сделай только ${scope} для узла ${n.id} «${n.title}». Конспект узла:\n${n.summary}\n${n.content}`;
      const out = await complete(app.settings, SYSTEM_PROMPT, [{ role: "user", content: buildUserTurn(ask, v, []) }], 12000);
      const j = extractJson<{ ops?: Op[] }>(out);
      applyOps(v, (j.ops ?? []).filter((o) => o.op === "upsert_test"));
      await app.persist();
      app.rerender();
    } catch (e) {
      app.toast(`⚠ ${(e as Error).message}`);
      b.disabled = false;
      b.textContent = t("gen_test");
    }
  });
}

const byId = (app: App, id: string) => app.vault.nodes.find((n) => n.id === id);
