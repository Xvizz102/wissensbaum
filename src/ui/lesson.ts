import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { md } from "../md";
import { chapterTestReady, isMastered, prereqsOf, statusOf, testFor } from "../progress";
import { chapterOf, neighbours, nextInSubject, supportsOf, topicsInOrder } from "../path";
import { openTest } from "./testRunner";
import { numMatch } from "../numbers";
import { complete, extractJson } from "../ai/providers";
import { SYSTEM_PROMPT, buildUserTurn } from "../ai/prompts";
import { applyOps } from "../store";
import type { Attempt, KNode, Op, Task } from "../types";
import { HUB } from "../skillLayout";
import { examGate, examParts, partState, examStatus } from "../exam";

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
function ensureOverlay(app: App) {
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
}

export function openNode(app: App, id: string, step?: Step) {
  if (id === HUB) return openExam(app);
  const n = app.vault.nodes.find((x) => x.id === id);
  if (!n) return;
  ensureOverlay(app);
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
        </button>${s === step && s === "theory" ? `<div class="rail-toc"></div>` : ""}`).join("")}
      </nav>
      <div class="ls-main">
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
      </div>
    </div>`);

  overlay!.querySelectorAll<HTMLElement>("[data-step]").forEach((b) => b.addEventListener("click", () => renderLesson(app, n, b.dataset.step as Step)));
  const sec = overlay!.querySelector<HTMLElement>(".ls-step")!;
  if (step === "theory") theory(app, n, sec);
  else if (step === "examples") examples(n, sec);
  else if (step === "tasks") tasks(app, n, sec);
  else testStep(app, n, sec);
  overlay!.querySelector(".ls-main")!.scrollTop = 0;
  if (step === "theory") toc(overlay!);
}

/** Оглавление длинной теории в левой колонке: видно, где ты и сколько ещё. */
function toc(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>(".rail-toc")!;
  const main = root.querySelector<HTMLElement>(".ls-main")!;
  const all = [...root.querySelectorAll<HTMLElement>(".ls-step .md h2")];
  const heads = all.length ? all : [...root.querySelectorAll<HTMLElement>(".ls-step .md h3")];
  if (heads.length < 2) return box.remove();
  const items = heads.map((h) => {
    const b = document.createElement("button");
    b.className = "toc-i";
    b.textContent = h.textContent;
    b.addEventListener("click", () => h.scrollIntoView({ block: "start" }));
    box.append(b);
    return b;
  });
  const spy = () => {
    const top = main.getBoundingClientRect().top + 120;
    const atEnd = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 4;
    let on = atEnd ? heads.length - 1 : 0;
    if (!atEnd) heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= top) on = i; });
    items.forEach((b, i) => {
      b.classList.toggle("on", i === on);
      b.classList.toggle("past", i < on);
      if (i === on) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    });
  };
  main.addEventListener("scroll", spy, { passive: true });
  spy();
}

function theory(app: App, n: KNode, sec: HTMLElement) {
  const v = app.vault;
  const st = statusOf(v, n);
  const pre = prereqsOf(v, n.id).filter((p) => !isMastered(p));
  const empty = !n.content && !n.goals?.length && !n.examples?.length && !n.tasks?.length;
  const sups = supportsOf(v, n.id);
  const main = n.support && n.supportFor ? v.nodes.find((x) => x.id === n.supportFor) : undefined;
  sec.innerHTML = `
    ${main ? `<div class="ls-sup">🧩 ${esc(t("support_for"))} <a data-go="${esc(main.id)}">${esc(main.title)}</a> · <span class="muted">${esc(t("support_optional"))}</span></div>` : ""}
    ${sups.length ? `<div class="ls-sup">💡 ${esc(t("support_hard"))} ${sups.map((x) => `<a data-go="${esc(x.id)}">${esc(x.title)}</a>${isMastered(x) ? " ★" : ""}`).join(", ")}</div>` : ""}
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
    <details class="ex" ${i === 0 ? "open" : ""}>
      <summary class="ex-h"><span>${esc(t("ls_example"))} ${i + 1}</span>${x.title ? ` ${esc(x.title)}` : ""}</summary>
      <div class="md ex-problem">${md(x.problem)}</div>
      <div class="ex-sol"><div class="lbl">${esc(t("ls_solution"))}</div><div class="md">${md(x.solution)}</div></div>
      ${x.explanation ? `<div class="ex-why"><div class="lbl">💬 ${esc(t("ls_why"))}</div><div class="md">${md(x.explanation)}</div></div>` : ""}
    </details>`).join("");
}

function tasks(app: App, n: KNode, sec: HTMLElement) {
  const v = app.vault;
  v.practice ??= {};
  const state = (v.practice[n.id] ??= {});
  const list = n.tasks ?? [];
  const tag = (id: string) => (id in state ? (state[id] ? `<span class="tag ok">✔ ${esc(t("ls_solved"))}</span>` : `<span class="tag bad">✘ ${esc(t("ls_try_again"))}</span>`) : "");
  sec.innerHTML = `<p class="muted">${esc(t("ls_tasks_hint"))}</p>` + list.map((x, i) => `
    <div class="task ${x.id in state ? (state[x.id] ? "ok" : "bad") : ""}" data-t="${esc(x.id)}">
      <div class="task-h"><span class="tn">${i + 1}</span>${x.parts?.length ? `<span class="muted small">${x.parts.length} ${esc(t("ls_steps"))}</span>` : ""}<span class="tag-slot">${tag(x.id)}</span></div>
      <div class="md">${md(x.prompt)}</div>
      ${x.parts?.length
        ? x.parts.map((p, j) => `<div class="part" data-p="${esc(p.id)}"><div class="part-h">${esc(t("t_part"))} ${j + 1}</div><div class="md">${md(p.prompt)}</div>${itemUI(p)}</div>`).join("")
          + (x.solution ? `<details class="full-sol"><summary>${esc(t("ls_full_solution"))}</summary><div class="md">${md(x.solution)}</div></details>` : "")
        : itemUI(x as Item)}
    </div>`).join("");

  const refresh = async (task: Task, box: HTMLElement) => {
    if (task.parts?.length) {
      const keys = task.parts.map((p) => `${task.id}.${p.id}`);
      if (keys.every((k) => k in state)) state[task.id] = keys.every((k) => state[k]);
    }
    await app.persist();
    if (task.id in state) {
      box.classList.toggle("ok", state[task.id]);
      box.classList.toggle("bad", !state[task.id]);
      box.querySelector(".tag-slot")!.innerHTML = tag(task.id);
    }
    const solved = list.filter((x) => state[x.id]).length;
    overlay!.querySelector('.rail-step[data-step="tasks"] small')!.textContent = `${solved} / ${list.length}`;
    overlay!.querySelector('.rail-step[data-step="tasks"]')!.classList.toggle("done", solved === list.length);
  };

  sec.querySelectorAll<HTMLElement>(".task").forEach((box) => {
    const task = list.find((x) => x.id === box.dataset.t)!;
    if (task.parts?.length) {
      box.querySelectorAll<HTMLElement>(".part").forEach((pb) => {
        const part = task.parts!.find((p) => p.id === pb.dataset.p)!;
        wireItem(pb, part, (ok) => {
          state[`${task.id}.${part.id}`] = ok;
          refresh(task, box);
        });
      });
    } else wireItem(box, task as Item, (ok) => {
      state[task.id] = ok;
      refresh(task, box);
    });
  });
}

type Item = { kind: "number" | "choice" | "open"; options?: string[]; answer: string | number; tolerance?: number; hint?: string; solution?: string };

function itemUI(x: Item) {
  return `<div class="task-in">${input(x)}</div>
    <div class="task-act">
      ${x.hint ? `<button class="btn ghost hint-b">💡 ${esc(t("ls_hint"))}</button>` : ""}
      <span class="spacer"></span>
      <button class="btn primary chk">${esc(x.kind === "open" ? t("ls_show_solution") : t("chk_check"))}</button>
    </div>
    ${x.hint ? `<div class="hint-box md" hidden>${md(x.hint)}</div>` : ""}
    <div class="task-res"></div>`;
}

/** Ввод, проверка, подсказка и решение для задачи или шага задачи. Только свои элементы (:scope >). */
function wireItem(box: HTMLElement, x: Item, done: (ok: boolean) => void) {
  const own = <T extends Element>(sel: string) => box.querySelector<T>(`:scope > ${sel}`);
  const res = own<HTMLElement>(".task-res")!;
  own(".task-act")!.querySelector(".hint-b")?.addEventListener("click", () => {
    const h = own<HTMLElement>(".hint-box")!;
    h.hidden = !h.hidden;
  });
  let choice: number | null = null;
  const inBox = own<HTMLElement>(".task-in")!;
  inBox.querySelectorAll<HTMLButtonElement>(".opt-btn").forEach((b) => b.addEventListener("click", () => {
    choice = Number(b.dataset.i);
    inBox.querySelectorAll(".opt-btn").forEach((o) => o.classList.toggle("picked", o === b));
  }));
  const sol = (open: boolean) => (x.solution ? `<details ${open ? "open" : ""}><summary>${esc(t("ls_solution"))}</summary><div class="md">${md(x.solution)}</div></details>` : "");
  const verdict = (ok: boolean) => {
    res.innerHTML = `<div class="${ok ? "v-ok" : "v-bad"}">${ok ? "✔ " + esc(t("correct")) : "✘ " + esc(t("chk_wrong"))}</div>${!ok ? `<div class="muted">${esc(t("reference"))}: ${md(refText(x), true)}</div>` : ""}${sol(!ok)}`;
    done(ok);
  };
  const chk = own(".task-act")!.querySelector<HTMLButtonElement>(".chk")!;
  chk.addEventListener("click", () => {
    if (x.kind === "number") {
      const el = inBox.querySelector<HTMLInputElement>("input")!;
      const ok = numMatch(el.value, x.answer, x.tolerance);
      if (ok === null) return el.focus();
      verdict(ok);
    } else if (x.kind === "choice") {
      if (choice === null) return;
      verdict(choice === Number(x.answer));
    } else {
      res.innerHTML = `<div class="muted">${esc(t("reference"))}:</div><div class="md">${md(String(x.answer))}</div>${sol(true)}
        <div class="task-act"><span class="muted">${esc(t("chk_self"))}</span><span class="spacer"></span><button class="btn self-no">✘ ${esc(t("chk_wrong"))}</button><button class="btn primary self-yes">✔ ${esc(t("correct"))}</button></div>`;
      res.querySelector(".self-yes")!.addEventListener("click", () => { done(true); res.querySelector(".task-act")!.remove(); });
      res.querySelector(".self-no")!.addEventListener("click", () => { done(false); res.querySelector(".task-act")!.remove(); });
    }
  });
  inBox.querySelector("input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") chk.click();
  });
}

function input(x: Item) {
  if (x.kind === "number") return `<input class="num-in" inputmode="decimal" placeholder="${esc(t("ls_your_answer"))}">`;
  if (x.kind === "choice") return (x.options ?? []).map((o, j) => `<button class="opt-btn" data-i="${j}"><kbd>${j + 1}</kbd><span>${md(o, true)}</span></button>`).join("");
  return `<textarea rows="3" placeholder="${esc(t("ls_your_answer"))}"></textarea>`;
}

const refText = (x: Item) => String(x.kind === "choice" ? x.options?.[Number(x.answer)] ?? "" : x.answer);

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
  const dr = v.drafts?.[test.id];
  const got = dr ? Object.values(dr.answers).filter((x) => x.trim()).length : 0;
  sec.innerHTML = `<div class="ls-start">
      <p>${esc(mastered ? t("ls_test_again") : t("ls_test_intro"))}</p>
      <p class="muted">${test.questions.length} ${esc(t("chk_questions"))} · ${esc(t("t_saved"))}</p>
      <button class="btn primary big go">${esc(got ? `${t("ls_test_resume")} (${got} / ${test.questions.length})` : mastered ? t("review") : t("ls_test_go"))}</button>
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
  const all = topicsInOrder(v, ch.id);
  const topics = all.filter((x) => !x.support);
  const next = nextInSubject(v, ch.subjectId);
  const doneN = topics.filter(isMastered).length;
  const test = testFor(v, ch.id);
  const ready = chapterTestReady(v, ch);
  const total = all.reduce((s, x) => s + (x.minutes ?? 0), 0);
  const depth = (x: KNode) => {
    let d = 0;
    for (let p = x; p.parentId && p.parentId !== ch.id && d < 10; d++) p = v.nodes.find((y) => y.id === p.parentId)!;
    return d;
  };

  frame(app, ch, `
    <div class="ls-body single">
      <div class="ls-main"><div class="ls-wrap">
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
          ${all.map((x) => {
            const s = statusOf(v, x);
            const i = topics.indexOf(x);
            if (x.support) return `<button class="ch-row support st-${s}" data-go="${esc(x.id)}" style="--d:${depth(x) + 1}">
              <span class="ch-dot">${s === "mastered" ? "★" : "＋"}</span>
              <span class="ch-t"><span><span class="sup-tag">${esc(t("support_tag"))}</span> ${esc(x.title)}</span>${x.summary ? `<small>${esc(x.summary)}</small>` : ""}</span>
              ${x.minutes ? `<span class="muted small">${x.minutes} ${esc(t("ls_min"))}</span>` : ""}
            </button>`;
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
            ${test && (ready || isMastered(ch)) ? `<button class="btn primary ft">${esc(v.drafts?.[test.id] ? t("ls_test_resume") : isMastered(ch) ? t("review") : t("ls_test_go"))}</button>` : ""}
          </div>
        </div>
        <section class="ch-test"></section>
      </div></div>
    </div>`);

  overlay!.querySelector(".ft")?.addEventListener("click", () => {
    const host = overlay!.querySelector<HTMLElement>(".ch-test")!;
    overlay!.querySelector<HTMLElement>(".ch-path")!.hidden = true;
    openTest(app, test!, { host, onDone: () => renderChapter(app, ch) });
    host.scrollIntoView({ behavior: "smooth" });
  });
}

/* ───────────────────────── Итоговая КР ───────────────────────── */

export function openExam(app: App) {
  ensureOverlay(app);
  const v = app.vault;
  const parts = examParts(v);
  const gate = examGate(v);
  const st = examStatus(v);
  const totalMin = parts.reduce((x, p) => x + (p.minutes ?? 0), 0);
  const passedN = parts.filter((p) => partState(v, p).passed).length;
  const hrs = (m: number) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} ${t("ls_hours")}` : `${m} ${t("ls_min")}`);
  overlay!.style.setProperty("--c", "#e3c47a");
  overlay!.innerHTML = `
    <header class="ls-top">
      <button class="btn ghost ls-close" title="Esc">← ${esc(t("ls_back"))}</button>
      <div class="crumbs"><span>${esc(t("ex_title"))}</span></div>
    </header>
    <div class="ls-body single"><div class="ls-main"><div class="ls-wrap ex-wrap">
      <div class="ex-hero ${st}">
        <div class="ex-emblem">${st === "mastered" ? "★" : st === "locked" ? "🔒" : "⚔"}</div>
        <h1>${esc(t("ex_title"))}</h1>
        <p class="muted">${parts.length} ${esc(t("ex_parts"))}${totalMin ? ` · ≈ ${hrs(totalMin)}` : ""}${parts.length ? ` · ${esc(t("ex_passed"))} ${passedN} / ${parts.length}` : ""}</p>
      </div>
      ${!parts.length ? `<div class="ls-empty"><p>${esc(t("ex_none"))}</p></div>` : ""}
      ${parts.length && !gate.open && st !== "mastered" ? `
        <div class="ex-gate">
          <h3>${esc(t("ex_gate"))}</h3>
          <div class="bar"><i style="width:${gate.total ? (gate.done / gate.total) * 100 : 0}%"></i></div>
          <p class="muted">${esc(t("ex_gate_n"))}: ${gate.done} / ${gate.total}</p>
          <div class="ex-subj">${gate.bySubject.map((x) => `<div class="ex-srow ${x.done === x.total ? "ok" : ""}" style="--sc:${esc(x.subject.color)}">
            <span>${esc(x.subject.title)}</span><span class="bar sm"><i style="width:${(x.done / x.total) * 100}%"></i></span><span class="muted small">${x.done}/${x.total}</span></div>`).join("")}</div>
        </div>` : ""}
      <div class="ex-parts">${parts.map((p, i) => {
        const subj = v.subjects.find((x) => x.id === p.nodeId);
        const ps = partState(v, p);
        const can = gate.open || st === "mastered";
        return `<div class="ex-part ${ps.passed ? "ok" : ""}" style="--sc:${esc(subj?.color ?? "#888")}">
          <span class="ex-n">${ps.passed ? "★" : i + 1}</span>
          <span class="ex-pt"><b>${esc(subj?.title ?? p.nodeId)}</b><small>${p.questions.length} ${esc(t("chk_questions"))}${p.minutes ? ` · ${hrs(p.minutes)}` : ""}${ps.last ? ` · ${esc(t("ex_last"))} ${Math.round(ps.last.score * 100)}%` : ""}</small></span>
          ${can ? `<button class="btn ${ps.passed ? "" : "primary"}" data-part="${esc(p.id)}">${esc(ps.inProgress ? `${t("ls_test_resume")} (${ps.got}/${p.questions.length})` : ps.passed ? t("review") : t("ex_start"))}</button>` : `<span class="muted small">🔒</span>`}
        </div>`;
      }).join("")}</div>
      <section class="ch-test"></section>
    </div></div></div>`;
  overlay!.querySelector(".ls-close")!.addEventListener("click", () => closeLesson(app));
  overlay!.querySelectorAll<HTMLElement>("[data-part]").forEach((b) => b.addEventListener("click", () => {
    const test = parts.find((p) => p.id === b.dataset.part)!;
    const host = overlay!.querySelector<HTMLElement>(".ch-test")!;
    overlay!.querySelectorAll<HTMLElement>(".ex-gate, .ex-parts, .ex-hero").forEach((e) => (e.hidden = true));
    openTest(app, test, { host, onDone: () => openExam(app) });
  }));
}
