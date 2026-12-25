import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { complete, extractJson } from "../ai/providers";
import { GRADE_PROMPT } from "../ai/prompts";
import { statusOf } from "../progress";
import {
  answerPlacement, nextQuestion, placementQuestions, placementState, placementSummary, placementTest, resetPlacement,
} from "../placement";
import type { KNode, Question, Test } from "../types";
import { md } from "../md";
import { numMatch } from "../numbers";

/** Какой предмет сейчас проходится (живёт, пока открыто приложение). */
let running: string | null = null;
export const isRunningCheck = () => running !== null;
/** Закрытое за текущий заход — для итога. */
let session: { closed: KNode[]; opened: number } = { closed: [], opened: 0 };

/** Вкладка «Проверка»: проверочный тест по каждому предмету. */
export function renderCheck(root: HTMLElement, app: App) {
  if (running && placementTest(app.vault, running)) return runView(root, app, running);
  running = null;
  overview(root, app);
}

function overview(root: HTMLElement, app: App) {
  const v = app.vault;
  if (!v.subjects.length) {
    root.innerHTML = `<div class="check-empty">${esc(t("chk_no_subjects"))}</div>`;
    return;
  }
  // Выделен один предмет: начатый, а если таких нет — первый непройденный. Пятнадцать одинаковых ярких кнопок не подсказывают, с чего начать.
  const open = v.subjects.filter((s) => { const p = placementTest(v, s.id); return p && nextQuestion(v, p); });
  const lead = (open.find((s) => placementSummary(v, s.id).answered > 0) ?? open[0])?.id;
  root.innerHTML = `
    <div class="check-head"><h2>${esc(t("chk_title"))}</h2><p class="muted">${esc(t("chk_sub"))}</p></div>
    <div class="check-grid">${v.subjects.map((s) => {
      const sm = placementSummary(v, s.id);
      const pct = sm.topics ? Math.round((sm.mastered / sm.topics) * 100) : 0;
      const started = sm.answered > 0;
      const done = sm.test && !nextQuestion(v, sm.test);
      return `<div class="check-card" style="--c:${esc(s.color)}">
        <div class="cc-top"><b>${esc(s.title)}</b><span class="muted">${sm.mastered} / ${sm.topics} ${esc(t("chk_topics"))}</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        ${sm.test
          ? `<div class="muted small">${sm.total} ${esc(t("chk_questions"))}${started ? ` · ${esc(t("chk_answered"))} ${sm.answered}, ${esc(t("chk_right"))} ${sm.correct}` : ""}</div>
             <div class="cc-act">
               <button class="btn ${s.id === lead ? "primary" : ""}" data-run="${esc(s.id)}" ${done ? "disabled" : ""}>${esc(done ? t("chk_done") : started ? t("chk_continue") : t("chk_start"))}</button>
               ${started ? `<button class="btn ghost" data-reset="${esc(s.id)}">${esc(t("chk_reset"))}</button>` : ""}
             </div>`
          : `<div class="muted small">${esc(t("chk_no_test"))}</div>
             <div class="cc-act"><button class="btn ghost" data-ask="${esc(s.title)}">${esc(t("chk_ask_ai"))}</button></div>`}
      </div>`;
    }).join("")}</div>`;

  root.querySelectorAll<HTMLElement>("[data-run]").forEach((b) => b.addEventListener("click", () => {
    running = b.dataset.run!;
    session = { closed: [], opened: 0 };
    renderCheck(root, app);
  }));
  root.querySelectorAll<HTMLElement>("[data-reset]").forEach((b) => b.addEventListener("click", async () => {
    if (b.dataset.armed !== "1") {
      b.dataset.armed = "1";
      b.textContent = t("chk_reset_sure");
      return;
    }
    resetPlacement(app.vault, b.dataset.reset!);
    await app.persist();
    renderCheck(root, app);
  }));
  root.querySelectorAll<HTMLElement>("[data-ask]").forEach((b) => b.addEventListener("click", () => {
    app.focusChat();
    const ta = document.querySelector<HTMLTextAreaElement>(".chat textarea");
    if (ta) {
      ta.value = t("chk_ask_text").replace("{s}", b.dataset.ask!);
      ta.dispatchEvent(new Event("input"));
    }
  }));
}

function runView(root: HTMLElement, app: App, subjectId: string) {
  const v = app.vault;
  const test = placementTest(v, subjectId)!;
  const subj = v.subjects.find((s) => s.id === subjectId)!;
  const qs = placementQuestions(v, test);
  const st = placementState(v, subjectId);
  const q = nextQuestion(v, test);
  void st;
  if (!q) return finishView(root, app, subjectId);
  const pos = qs.indexOf(q);

  const topic = v.nodes.find((n) => n.id === q.targetNodeIds[0]);
  const chapter = chapterOf(app, topic);
  root.innerHTML = `
    <div class="run" style="--c:${esc(subj.color)}">
      <header>
        <div class="muted small">${esc(subj.title)}${chapter ? " · " + esc(chapter.title) : ""}</div>
        <button class="btn ghost stop" title="Esc">${esc(t("chk_stop"))}</button>
      </header>
      <div class="bar"><i style="width:${(pos / qs.length) * 100}%"></i></div>
      <div class="muted small">${pos + 1} / ${qs.length}${session.closed.length ? ` · ★ ${session.closed.length}` : ""}</div>
      <div class="qcard">
        <div class="qtopic"><span class="vec v-${esc(q.vector)}">${esc(t("v_" + q.vector))}</span> ${esc(topic?.title ?? "")}</div>
        ${q.context ? `<div class="t-case"><div class="lbl">📋 ${esc(t("t_case"))}</div><div class="md">${md(q.context)}</div></div>` : ""}
        <div class="qprompt md">${md(q.prompt)}</div>
        <div class="qbody">${q.kind === "choice"
          ? (q.options ?? []).map((o, j) => `<button class="opt-btn" data-i="${j}"><kbd>${j + 1}</kbd><span>${md(o, true)}</span></button>`).join("")
          : q.kind === "number"
          ? `<div class="qrow left"><input class="num-in" inputmode="decimal" placeholder="${esc(t("chk_type"))}"><button class="btn primary check-num">${esc(t("chk_check"))}</button></div>`
          : `<textarea rows="4" placeholder="${esc(t("chk_type"))}"></textarea>
             <div class="qrow"><button class="btn primary check-open">${esc(t("chk_check"))}</button></div>`}
        </div>
        <div class="qverdict"></div>
        <div class="qrow">
          <button class="btn ghost idk">${esc(t("chk_idk"))}</button>
          <button class="btn primary next" hidden>${esc(t("chk_next"))} ↵</button>
        </div>
      </div>
    </div>`;

  const verdict = root.querySelector<HTMLElement>(".qverdict")!;
  const next = root.querySelector<HTMLButtonElement>(".next")!;
  const idk = root.querySelector<HTMLButtonElement>(".idk")!;
  let done = false;

  const record = async (correct: boolean, note = "") => {
    if (done) return;
    done = true;
    const v = app.vault; // карту могли перечитать извне, пока шёл вопрос
    const before = new Set(v.nodes.filter((n) => statusOf(v, n) === "available").map((n) => n.id));
    const closed = answerPlacement(v, app.settings, test, q, correct);
    session.closed.push(...closed);
    session.opened += v.nodes.filter((n) => statusOf(v, n) === "available" && !before.has(n.id)).length;
    await app.persist();
    const ref = q.kind === "choice" ? q.options?.[Number(q.answer)] : q.answer;
    verdict.innerHTML = `<div class="${correct ? "ok" : "bad"}">${correct ? "✔ " + esc(t("correct")) : "✘ " + esc(t("chk_wrong"))}${note ? ` · ${esc(note)}` : ""}</div>
      ${!correct ? `<div class="ref"><b>${esc(t("reference"))}:</b> ${md(String(ref ?? ""), true)}</div>` : ""}
      ${closed.length ? `<div class="unlocked">★ ${esc(t("chk_closed"))}: ${closed.map((n) => esc(n.title)).join(", ")}</div>` : ""}`;
    idk.hidden = true;
    next.hidden = false;
    next.focus();
    app.rerender();
  };

  // Выбор варианта — сразу видно, верно ли.
  root.querySelectorAll<HTMLButtonElement>(".opt-btn").forEach((b) => b.addEventListener("click", () => {
    if (done) return;
    const i = Number(b.dataset.i);
    const right = Number(q.answer);
    root.querySelectorAll<HTMLButtonElement>(".opt-btn").forEach((x) => {
      x.disabled = true;
      if (Number(x.dataset.i) === right) x.classList.add("ok");
    });
    if (i !== right) b.classList.add("bad");
    record(i === right);
  }));

  // Число: понимаем 1.800, 1,5, 8 %.
  const numIn = root.querySelector<HTMLInputElement>(".num-in");
  const checkNum = () => {
    if (done || !numIn) return;
    const ok = numMatch(numIn.value, q.answer, q.tolerance);
    if (ok === null) return numIn.focus();
    numIn.readOnly = true;
    record(ok);
  };
  root.querySelector(".check-num")?.addEventListener("click", checkNum);
  numIn?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !done) { e.preventDefault(); e.stopPropagation(); checkNum(); }
  });
  setTimeout(() => numIn?.focus(), 30);

  // Открытый вопрос: ИИ, если подключён, иначе сверка с эталоном самим.
  root.querySelector<HTMLButtonElement>(".check-open")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const ta = root.querySelector<HTMLTextAreaElement>("textarea")!;
    const ans = ta.value.trim();
    if (!ans) return ta.focus();
    btn.disabled = true;
    ta.readOnly = true;
    if (app.settings.provider !== "none") {
      verdict.textContent = t("grading");
      try {
        const out = await complete(app.settings, GRADE_PROMPT, [
          { role: "user", content: `${q.context ? `Кейс: ${q.context}\n` : ""}Вопрос: ${q.prompt}\nЭталон: ${q.answer}\nКритерии: ${q.rubric ?? "-"}\nОтвет студента: ${ans}` },
        ], 400);
        const j = extractJson<{ correct: boolean; feedback?: string }>(out);
        return record(!!j.correct, j.feedback ?? "");
      } catch { /* падаем на самопроверку */ }
    }
    selfGrade(q, verdict, record);
  });

  idk.addEventListener("click", () => record(false));
  next.addEventListener("click", () => renderCheck(root, app));
  root.querySelector(".stop")!.addEventListener("click", () => stop(root, app));

  // Клавиши: 1–9 — вариант, Enter — дальше, Esc — закончить.
  const onKey = (e: KeyboardEvent) => {
    if (!document.body.contains(next) || root.hidden) return window.removeEventListener("keydown", onKey);
    if (document.querySelector(".modal, .palette, .lesson")) return;
    const typing = (e.target as HTMLElement).closest("textarea, input");
    if (e.key === "Escape") { e.preventDefault(); stop(root, app); }
    else if (e.key === "Enter" && !next.hidden && !(e.target as HTMLElement).closest(".stop")) { e.preventDefault(); renderCheck(root, app); }
    else if (!typing && /^[1-9]$/.test(e.key)) root.querySelector<HTMLButtonElement>(`.opt-btn[data-i="${Number(e.key) - 1}"]`)?.click();
  };
  window.addEventListener("keydown", onKey);
}

function selfGrade(q: Question, verdict: HTMLElement, record: (c: boolean) => void) {
  verdict.innerHTML = `<div class="ref"><b>${esc(t("reference"))}:</b> ${md(String(q.answer), true)}${q.rubric ? `<br><i>${esc(q.rubric)}</i>` : ""}</div>
    <div class="muted small">${esc(t("chk_self"))}</div>
    <div class="qrow"><button class="btn self-no">✘ ${esc(t("chk_wrong"))}</button><button class="btn primary self-yes">✔ ${esc(t("correct"))}</button></div>`;
  verdict.querySelector(".self-yes")!.addEventListener("click", () => record(true));
  verdict.querySelector(".self-no")!.addEventListener("click", () => record(false));
}

function stop(root: HTMLElement, app: App) {
  const sid = running!;
  running = null;
  finishView(root, app, sid, true);
}

function finishView(root: HTMLElement, app: App, subjectId: string, early = false) {
  running = null;
  const subj = app.vault.subjects.find((s) => s.id === subjectId);
  const sm = placementSummary(app.vault, subjectId);
  const closed = session.closed;
  root.innerHTML = `
    <div class="run finish" style="--c:${esc(subj?.color)}">
      <h2>${esc(early ? t("chk_saved") : t("chk_all_done"))}</h2>
      <p class="muted">${esc(subj?.title)} · ${sm.mastered} / ${sm.topics} ${esc(t("chk_topics"))}</p>
      <div class="bar"><i style="width:${sm.topics ? (sm.mastered / sm.topics) * 100 : 0}%"></i></div>
      ${closed.length
        ? `<p>★ ${esc(t("chk_closed_n"))}: <b>${closed.length}</b>${session.opened ? ` · ${esc(t("chk_opened_n"))}: <b>${session.opened}</b>` : ""}</p>
           <div class="closed-list">${closed.map((n) => `<span class="chip" data-go="${esc(n.id)}">${esc(n.title)}</span>`).join("")}</div>`
        : `<p class="muted">${esc(t("chk_none_closed"))}</p>`}
      <div class="qrow">
        <button class="btn ghost back">${esc(t("chk_back"))}</button>
        ${closed.length ? `<button class="btn primary show">${esc(t("chk_show_map"))}</button>` : ""}
      </div>
    </div>`;
  const ids = closed.map((n) => n.id);
  session = { closed: [], opened: 0 };
  root.querySelector(".back")!.addEventListener("click", () => renderCheck(root, app));
  root.querySelector(".show")?.addEventListener("click", () => {
    document.querySelector<HTMLElement>('[data-view="map"]')?.click();
    setTimeout(() => app.map.flash(ids), 120);
  });
  root.querySelectorAll<HTMLElement>("[data-go]").forEach((c) => c.addEventListener("click", () => app.select(c.dataset.go!, true)));
}

function chapterOf(app: App, n?: KNode): KNode | undefined {
  let p = n;
  while (p && p.kind !== "chapter") p = p.parentId ? app.vault.nodes.find((x) => x.id === p!.parentId) : undefined;
  return p;
}

export type { Test };
