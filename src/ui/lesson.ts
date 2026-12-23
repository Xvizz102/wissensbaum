import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { md } from "../md";
import { chapterTestReady, isMastered, prereqsOf, statusOf, testFor } from "../progress";
import { chapterOf, neighbours, nextInSubject, topicsInOrder } from "../path";
import { openTest } from "./testRunner";
import { complete, extractJson } from "../ai/providers";
import { SYSTEM_PROMPT, buildUserTurn } from "../ai/prompts";
import { applyOps } from "../store";
import type { Attempt, KNode, Op, Task } from "../types";

// Урок и глава на весь экран. Всё по порядку: зачем → теория → примеры → задачи → контрольная.
// Никаких поисков: открыл, прошёл шаги, закрыл.

type Step = "theory" | "examples" | "tasks" | "test";
const STEPS: Step[] = ["theory", "examples", "tasks", "test"];
const STEP_ICON: Record<Step, string> = { theory: "📖", examples: "💡", tasks: "✍", test: "🏁" };

let overlay: HTMLElement | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;

export const lessonOpen = () => !!overlay;

export function closeLesson(app?: App) {
  if (!overlay) return;
  const o = overlay;
  overlay = null;
  if (onKey) window.removeEventListener("keydown", onKey, true);
  onKey = null;
  o.classList.add("closing");
  setTimeout(() => o.remove(), 180);
  app?.rerender();
}

/** Открыть узел: тема → урок, глава → обзор главы. */
export function openNode(app: App, id: string, step?: Step) {
  const n = app.vault.nodes.find((x) => x.id === id);
  if (!n) return;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "lesson";
    document.body.appendChild(overlay);
    onKey = (e) => {
      if (e.key !== "Escape" || !overlay) return;
      if ((e.target as HTMLElement).closest("textarea, input")) return (e.target as HTMLElement).blur();
      e.stopPropagation();
      closeLesson(app);
    };
    window.addEventListener("keydown", onKey, true);
  }
  app.selected = n.id;
  if (n.kind === "chapter") renderChapter(app, n);
  else renderLesson(app, n, step);
}

function frame(app: App, n: KNode, inner: string) {
  const v = app.vault;
  const subj = v.subjects.find((s) => s.id === n.subjectId);
  const ch = n.kind === "chapter" ? undefined : chapterOf(v, n);
  const nb = n.kind === "topic" ? neighbours(v, n) : {};
  overlay!.style.setProperty("--c", subj?.color ?? "#8ea7d9");
  overlay!.innerHTML = `
    <header class="ls-top">
      <button class="btn ghost ls-close" title="Esc">← ${esc(t("ls_back"))}</button>
      <div class="crumbs"><span>${esc(subj?.title)}</span>${ch ? ` <i>›</i> <a data-go="${esc(ch.id)}">${esc(ch.title)}</a>` : ""}</div>
      <div class="spacer"></div>
      ${nb.prev ? `<button class="btn ghost" data-go="${esc(nb.prev.id)}" title="${esc(nb.prev.title)}">← ${esc(t("ls_prev"))}</button>` : ""}
      ${nb.next ? `<button class="btn ghost" data-go="${esc(nb.next.id)}" title="${esc(nb.next.title)}">${esc(t("ls_next_topic"))} →</button>` : ""}
    </header>
    ${inner}`;
  overlay!.querySelector(".ls-close")!.addEventListener("click", () => closeLesson(app));
  overlay!.querySelectorAll<HTMLElement>("[data-go]").forEach((a) => a.addEventListener("click", () => openNode(app, a.dataset.go!)));
}

/* ───────────────────────── Урок темы ───────────────────────── */

function availableSteps(n: KNode): Step[] {
  return STEPS.filter((s) => s === "theory" || s === "test" || (s === "examples" ? !!n.examples?.length : !!n.tasks?.length));
}

function renderLesson(app: App, n: KNode, want?: Step) {
  const v = app.vault;
  const steps = availableSteps(n);
  const saved = localStorage.getItem("wb.step." + n.id) as Step | null;
  const step: Step = want && steps.includes(want) ? want : saved && steps.includes(saved) ? saved : "theory";
  localStorage.setItem("wb.step." + n.id, step);
  const st = statusOf(v, n);
  const solved = v.practice?.[n.id] ?? {};
  const solvedN = (n.tasks ?? []).filter((x) => solved[x.id]).length;
  const test = testFor(v, n.id);
  const done = (s: Step) =>
    s === "test" ? isMastered(n) : s === "tasks" ? !!n.tasks?.length && solvedN === n.tasks.length : steps.indexOf(s) < steps.indexOf(step);
  const idx = steps.indexOf(step);

  frame(app, n, `
    <div class="ls-body">
      <nav class="ls-rail">
        ${steps.map((s, i) => `<button class="rail-step ${s === step ? "on" : ""} ${done(s) ? "done" : ""}" data-step="${s}">
          <span class="num">${done(s) ? "✓" : i + 1}</span>
          <span><b>${STEP_ICON[s]} ${esc(t("ls_" + s))}</b>${s === "tasks" ? `<small>${solvedN} / ${n.tasks!.length}</small>` : s === "test" && test ? `<small>${test.questions.length} ${esc(t("chk_questions"))}</small>` : ""}</span>
        </button>`).join("")}
      </nav>
      <main class="ls-main">
        <div class="ls-wrap">
          <div class="ls-title">
            <h1>${esc(n.title)}</h1>
            <div class="ls-meta"><span class="badge st-${st}">${esc(t(st))}</span>${n.minutes ? `<span class="muted">≈ ${n.minutes} ${esc(t("ls_min"))}</span>` : ""}</div>
          </div>
          <section class="ls-step" data-s="${step}"></section>
          <footer class="ls-nav">
            ${idx > 0 ? `<button class="btn ghost" data-step="${steps[idx - 1]}">← ${esc(t("ls_" + steps[idx - 1]))}</button>` : "<span></span>"}
            ${idx < steps.length - 1 ? `<button class="btn primary big" data-step="${steps[idx + 1]}">${esc(t("ls_next"))}: ${STEP_ICON[steps[idx + 1]]} ${esc(t("ls_" + steps[idx + 1]))} →</button>` : ""}
          </footer>
        </div>
      </main>
    </div>`);

  overlay!.querySelectorAll<HTMLElement>("[data-step]").forEach((b) => b.addEventListener("click", () => renderLesson(app, n, b.dataset.step as Step)));
  const sec = overlay!.querySelector<HTMLElement>(".ls-step")!;
  if (step === "theory") theory(app, n, sec);
  else if (step === "examples") examples(n, sec);
  else if (step === "tasks") tasks(app, n, sec);
  else testStep(app, n, sec);
  overlay!.querySelector(".ls-main")!.scrollTop = 0;
}

function theory(app: App, n: KNode, sec: HTMLElement) {
  const v = app.vault;
  const st = statusOf(v, n);
  const pre = prereqsOf(v, n.id).filter((p) => !isMastered(p));
  const empty = !n.content && !n.goals?.length && !n.examples?.length && !n.tasks?.length;
  sec.innerHTML = `
    ${st === "locked" && pre.length ? `<div class="ls-lock">🔒 ${esc(t("ls_locked"))} ${pre.map((p) => `<a data-go="${esc(p.id)}">${esc(p.title)}</a>`).join(", ")}</div>` : ""}
    ${n.goals?.length ? `<div class="ls-goals"><h3>${esc(t("ls_goals"))}</h3><ul>${n.goals.map((g) => `<li>${md(g, true)}</li>`).join("")}</ul></div>` : ""}
    ${n.summary && !n.content ? `<p class="ls-lead">${md(n.summary, true)}</p>` : ""}
    ${n.content ? `<article class="md">${md(n.content)}</article>` : ""}
    ${empty ? `<div class="ls-empty"><p>${esc(t("ls_empty"))}</p>${app.settings.provider !== "none" ? `<button class="btn primary gen">✨ ${esc(t("ls_gen"))}</button>` : `<p class="muted">${esc(t("ls_empty_hint"))}</p>`}</div>` : ""}`;
  sec.querySelectorAll<HTMLElement>("[data-go]").forEach((a) => a.addEventListener("click", () => openNode(app, a.dataset.go!)));
  sec.querySelector<HTMLButtonElement>(".gen")?.addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    b.textContent = t("thinking");
    try {
      const ask = `Сделай полный урок для темы ${n.id} «${n.title}»: upsert_node с goals, minutes, content, examples, tasks и upsert_test (scope="topic"). Сохрани parentId, subjectId, kind, title. Что известно: ${n.summary}\n${n.content}`;
      const out = await complete(app.settings, SYSTEM_PROMPT, [{ role: "user", content: buildUserTurn(ask, v, []) }], 16000);
      const j = extractJson<{ ops?: Op[] }>(out);
      applyOps(v, (j.ops ?? []).filter((o) => (o.op === "upsert_node" && o.id === n.id) || o.op === "upsert_test"));
      await app.persist();
      openNode(app, n.id, "theory");
    } catch (err) {
      app.toast(`⚠ ${(err as Error).message}`);
      b.disabled = false;
      b.textContent = t("ls_gen");
    }
  });
}

function examples(n: KNode, sec: HTMLElement) {
  sec.innerHTML = (n.examples ?? []).map((x, i) => `
    <div class="ex">
      <div class="ex-h">${esc(t("ls_example"))} ${i + 1}${x.title ? ` · ${esc(x.title)}` : ""}</div>
      <div class="md ex-problem">${md(x.problem)}</div>
      <div class="ex-sol"><div class="lbl">${esc(t("ls_solution"))}</div><div class="md">${md(x.solution)}</div></div>
      ${x.explanation ? `<div class="ex-why"><div class="lbl">💬 ${esc(t("ls_why"))}</div><div class="md">${md(x.explanation)}</div></div>` : ""}
    </div>`).join("");
}

function tasks(app: App, n: KNode, sec: HTMLElement) {
  const v = app.vault;
  v.practice ??= {};
  const state = (v.practice[n.id] ??= {});
  sec.innerHTML = `<p class="muted">${esc(t("ls_tasks_hint"))}</p>` + (n.tasks ?? []).map((x, i) => `
    <div class="task ${x.id in state ? (state[x.id] ? "ok" : "bad") : ""}" data-t="${esc(x.id)}">
      <div class="task-h"><span class="tn">${i + 1}</span>${x.id in state ? (state[x.id] ? `<span class="tag ok">✔ ${esc(t("ls_solved"))}</span>` : `<span class="tag bad">✘ ${esc(t("ls_try_again"))}</span>`) : ""}</div>
      <div class="md">${md(x.prompt)}</div>
      <div class="task-in">${input(x)}</div>
      <div class="task-act">
        ${x.hint ? `<button class="btn ghost hint-b">💡 ${esc(t("ls_hint"))}</button>` : ""}
        <span class="spacer"></span>
        ${x.kind === "open" ? `<button class="btn primary chk">${esc(t("ls_show_solution"))}</button>` : `<button class="btn primary chk">${esc(t("chk_check"))}</button>`}
      </div>
      ${x.hint ? `<div class="hint-box md" hidden>${md(x.hint)}</div>` : ""}
      <div class="task-res"></div>
    </div>`).join("");

  sec.querySelectorAll<HTMLElement>(".task").forEach((box) => {
    const task = n.tasks!.find((x) => x.id === box.dataset.t)!;
    const res = box.querySelector<HTMLElement>(".task-res")!;
    box.querySelector(".hint-b")?.addEventListener("click", () => {
      const h = box.querySelector<HTMLElement>(".hint-box")!;
      h.hidden = !h.hidden;
    });
    let choice: number | null = null;
    box.querySelectorAll<HTMLButtonElement>(".opt-btn").forEach((b) => b.addEventListener("click", () => {
      choice = Number(b.dataset.i);
      box.querySelectorAll(".opt-btn").forEach((x) => x.classList.toggle("picked", x === b));
    }));
    const save = async (ok: boolean) => {
      state[task.id] = ok;
      await app.persist();
      box.classList.toggle("ok", ok);
      box.classList.toggle("bad", !ok);
      const total = n.tasks!.length;
      const solved = n.tasks!.filter((x) => state[x.id]).length;
      overlay!.querySelector('.rail-step[data-step="tasks"] small')!.textContent = `${solved} / ${total}`;
      overlay!.querySelector('.rail-step[data-step="tasks"]')!.classList.toggle("done", solved === total);
    };
    const showSolution = (open: boolean) =>
      task.solution ? `<details ${open ? "open" : ""}><summary>${esc(t("ls_solution"))}</summary><div class="md">${md(task.solution)}</div></details>` : "";
    const verdict = (ok: boolean) => {
      res.innerHTML = `<div class="${ok ? "v-ok" : "v-bad"}">${ok ? "✔ " + esc(t("correct")) : "✘ " + esc(t("chk_wrong"))}</div>${!ok ? `<div class="muted">${esc(t("reference"))}: ${md(refText(task), true)}</div>` : ""}${showSolution(!ok)}`;
      save(ok);
    };
    box.querySelector(".chk")!.addEventListener("click", () => {
      if (task.kind === "number") {
        const raw = box.querySelector<HTMLInputElement>("input")!.value;
        const ok = numMatch(raw, task.answer, task.tolerance);
        if (ok === null) return box.querySelector<HTMLInputElement>("input")!.focus();
        verdict(ok);
      } else if (task.kind === "choice") {
        if (choice === null) return;
        verdict(choice === Number(task.answer));
      } else {
        // Открытая: показываем эталон и решение, человек сам отмечает.
        res.innerHTML = `<div class="muted">${esc(t("reference"))}:</div><div class="md">${md(String(task.answer))}</div>${showSolution(true)}
          <div class="task-act"><span class="muted">${esc(t("chk_self"))}</span><span class="spacer"></span><button class="btn self-no">✘ ${esc(t("chk_wrong"))}</button><button class="btn primary self-yes">✔ ${esc(t("correct"))}</button></div>`;
        res.querySelector(".self-yes")!.addEventListener("click", () => { save(true); res.querySelector(".task-act")!.remove(); });
        res.querySelector(".self-no")!.addEventListener("click", () => { save(false); res.querySelector(".task-act")!.remove(); });
      }
    });
    box.querySelector("input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") box.querySelector<HTMLButtonElement>(".chk")!.click();
    });
  });
}

function input(x: Task) {
  if (x.kind === "number") return `<input class="num-in" inputmode="decimal" placeholder="${esc(t("ls_your_answer"))}">`;
  if (x.kind === "choice") return (x.options ?? []).map((o, j) => `<button class="opt-btn" data-i="${j}"><kbd>${j + 1}</kbd><span>${md(o, true)}</span></button>`).join("");
  return `<textarea rows="3" placeholder="${esc(t("ls_your_answer"))}"></textarea>`;
}

const refText = (x: Task) => String(x.kind === "choice" ? x.options?.[Number(x.answer)] ?? "" : x.answer);

/**
 * Все разумные прочтения числа: «1.800» — и 1800 (немецкие тысячи), и 1.8;
 * «1,5» — 1.5; «8 %» — и 8, и 0.08. Ответ засчитывается, если совпало любое.
 */
export function nums(raw: string): number[] {
  const s = raw.trim().replace(/[\s\u00a0']/g, "").replace(/−/g, "-");
  const m = s.match(/-?[\d.,]+(e-?\d+)?/i);
  if (!m) return [];
  const t = m[0];
  const out = new Set<number>();
  const add = (x: string) => {
    const v = parseFloat(x);
    if (Number.isFinite(v)) out.add(v);
  };
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) add(t.replace(/\./g, "").replace(",", ".")); // 1.800 / 1.800,50
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) add(t.replace(/,/g, "")); // 1,800 / 1,800.50
  if (/^-?\d+(,\d+)?$/.test(t)) add(t.replace(",", ".")); // 1,5
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) add(t); // 1.5
  if (!out.size) add(t.replace(/\.(?=.*[.,])/g, "").replace(",", "."));
  if (/%/.test(s)) for (const v of [...out]) out.add(v / 100);
  return [...out];
}

function numMatch(raw: string, answer: string | number, tol?: number): boolean | null {
  const got = nums(raw);
  if (!got.length) return null;
  const want = typeof answer === "number" ? [answer] : nums(String(answer));
  return want.some((w) => got.some((g) => Math.abs(g - w) <= (tol ?? Math.max(0.01, Math.abs(w) * 1e-3))));
}

function testStep(app: App, n: KNode, sec: HTMLElement) {
  const v = app.vault;
  const test = testFor(v, n.id);
  const st = statusOf(v, n);
  if (!test) {
    sec.innerHTML = `<div class="ls-empty"><p>${esc(t("ls_no_test"))}</p></div>`;
    return;
  }
  if (st === "locked") {
    const pre = prereqsOf(v, n.id).filter((p) => !isMastered(p));
    sec.innerHTML = `<div class="ls-lock">🔒 ${esc(t("ls_test_locked"))} ${pre.map((p) => `<a data-go="${esc(p.id)}">${esc(p.title)}</a>`).join(", ") || esc(t("ls_parent_first"))}</div>`;
    sec.querySelectorAll<HTMLElement>("[data-go]").forEach((a) => a.addEventListener("click", () => openNode(app, a.dataset.go!)));
    return;
  }
  const mastered = isMastered(n);
  sec.innerHTML = `<div class="ls-start">
      <p>${esc(mastered ? t("ls_test_again") : t("ls_test_intro"))}</p>
      <button class="btn primary big go">${esc(mastered ? t("review") : t("ls_test_go"))}</button>
    </div>`;
  sec.querySelector(".go")!.addEventListener("click", () => {
    openTest(app, test, { host: sec, onDone: (a) => afterTest(app, n, sec, a) });
  });
}

function afterTest(app: App, n: KNode, sec: HTMLElement, a: Attempt | null) {
  if (!a) return renderLesson(app, n, "test");
  const v = app.vault;
  const next = nextInSubject(v, n.subjectId);
  if (a.passed) {
    sec.innerHTML = `<div class="ls-win">
      <div class="star">★</div><h2>${esc(t("ls_win"))}</h2>
      <p class="muted">${Math.round(a.score * 100)}%</p>
      <div class="row">
        <button class="btn ghost map">${esc(t("ls_back"))}</button>
        ${next ? `<button class="btn primary big nx">${esc(t("ls_next"))}: ${esc(next.title)} →</button>` : ""}
      </div></div>`;
    sec.querySelector(".nx")?.addEventListener("click", () => openNode(app, next!.id));
  } else {
    const weak = a.weakNodeIds.map((id) => v.nodes.find((x) => x.id === id)?.title ?? id);
    sec.innerHTML = `<div class="ls-win fail">
      <h2>${esc(t("ls_fail"))} · ${Math.round(a.score * 100)}%</h2>
      ${weak.length ? `<p>${esc(t("weak_nodes"))}: ${weak.map(esc).join(", ")}</p>` : ""}
      <div class="row">
        <button class="btn ghost th">📖 ${esc(t("ls_theory"))}</button>
        <button class="btn primary again">${esc(t("ls_retry"))}</button>
      </div></div>`;
    sec.querySelector(".th")!.addEventListener("click", () => renderLesson(app, n, "theory"));
    sec.querySelector(".again")!.addEventListener("click", () => renderLesson(app, n, "test"));
  }
  sec.querySelector(".map")?.addEventListener("click", () => closeLesson(app));
  overlay!.querySelectorAll(".rail-step").forEach((r) => r.classList.toggle("done", r.getAttribute("data-step") === "test" ? isMastered(n) : r.classList.contains("done")));
}

/* ───────────────────────── Глава ───────────────────────── */

function renderChapter(app: App, ch: KNode) {
  const v = app.vault;
  const topics = topicsInOrder(v, ch.id);
  const next = nextInSubject(v, ch.subjectId);
  const doneN = topics.filter(isMastered).length;
  const test = testFor(v, ch.id);
  const ready = chapterTestReady(v, ch);
  const total = topics.reduce((s, x) => s + (x.minutes ?? 0), 0);
  const depth = (x: KNode) => {
    let d = 0;
    for (let p = x; p.parentId && p.parentId !== ch.id && d < 10; d++) p = v.nodes.find((y) => y.id === p.parentId)!;
    return d;
  };

  frame(app, ch, `
    <div class="ls-body single">
      <main class="ls-main"><div class="ls-wrap">
        <div class="ls-title">
          <div class="muted small">${esc(t("ls_chapter"))}</div>
          <h1>${esc(ch.title)}</h1>
          <div class="ls-meta"><span class="badge st-${statusOf(v, ch)}">${esc(t(statusOf(v, ch)))}</span>
            <span class="muted">${doneN} / ${topics.length} ${esc(t("chk_topics"))}</span>${total ? `<span class="muted">≈ ${Math.round(total / 6) / 10} ${esc(t("ls_hours"))}</span>` : ""}</div>
          <div class="bar"><i style="width:${topics.length ? (doneN / topics.length) * 100 : 0}%"></i></div>
        </div>
        ${ch.goals?.length ? `<div class="ls-goals"><h3>${esc(t("ls_goals"))}</h3><ul>${ch.goals.map((g) => `<li>${md(g, true)}</li>`).join("")}</ul></div>` : ""}
        ${ch.content ? `<article class="md">${md(ch.content)}</article>` : ch.summary ? `<p class="ls-lead">${md(ch.summary, true)}</p>` : ""}
        <div class="ch-path">
          ${topics.map((x, i) => {
            const s = statusOf(v, x);
            const isNext = next?.id === x.id;
            return `<button class="ch-row st-${s} ${isNext ? "next" : ""}" data-go="${esc(x.id)}" style="--d:${depth(x)}">
              <span class="ch-dot">${s === "mastered" ? "★" : s === "locked" ? "🔒" : s === "weak" ? "!" : s === "rusty" ? "⟳" : i + 1}</span>
              <span class="ch-t">${esc(x.title)}${x.summary ? `<small>${esc(x.summary)}</small>` : ""}</span>
              ${x.minutes ? `<span class="muted small">${x.minutes} ${esc(t("ls_min"))}</span>` : ""}
              ${isNext ? `<span class="go-chip">▶ ${esc(t("ls_learn"))}</span>` : ""}
            </button>`;
          }).join("")}
          <div class="ch-row final ${ready ? "ready" : ""} ${next?.id === ch.id ? "next" : ""}">
            <span class="ch-dot">🏁</span>
            <span class="ch-t">${esc(t("chapter_test"))}<small>${test ? (ready || isMastered(ch) ? esc(t("ls_final_ready")) : `${esc(t("chapter_not_ready"))} (${doneN}/${topics.length})`) : esc(t("ls_no_test"))}</small></span>
            ${test && (ready || isMastered(ch)) ? `<button class="btn primary ft">${esc(isMastered(ch) ? t("review") : t("ls_test_go"))}</button>` : ""}
          </div>
        </div>
        <section class="ch-test"></section>
      </div></main>
    </div>`);

  overlay!.querySelector(".ft")?.addEventListener("click", () => {
    const host = overlay!.querySelector<HTMLElement>(".ch-test")!;
    overlay!.querySelector<HTMLElement>(".ch-path")!.hidden = true;
    openTest(app, test!, { host, onDone: () => renderChapter(app, ch) });
    host.scrollIntoView({ behavior: "smooth" });
  });
}
