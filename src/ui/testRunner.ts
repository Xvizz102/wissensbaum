import type { App } from "../app";
import { closeModal, el, esc } from "../app";
import { t } from "../i18n";
import { recordAttempt } from "../progress";
import { complete, extractJson } from "../ai/providers";
import { GRADE_PROMPT } from "../ai/prompts";
import { md } from "../md";
import { numMatch } from "../numbers";
import type { Attempt, Question, Test, TestDraft } from "../types";

// Большой тест: по одному вопросу на экран, ответы сохраняются на ходу —
// можно закрыть приложение и продолжить с того же места. В конце проверка всего сразу.

export function openTest(app: App, test: Test, opts: { host?: HTMLElement; onDone?: (a: Attempt | null) => void } = {}) {
  const v = app.vault;
  const node = v.nodes.find((n) => n.id === test.nodeId);
  const qs = test.questions;
  const root = opts.host ? el("div", "inline-test") : el("div", "modal full");
  if (opts.host) {
    opts.host.innerHTML = "";
    opts.host.appendChild(root);
  } else document.body.appendChild(root);

  v.drafts ??= {};
  const draft: TestDraft = (v.drafts[test.id] ??= { answers: {}, idx: 0, updatedAt: new Date().toISOString() });
  draft.idx = Math.min(draft.idx, qs.length - 1);
  let saveT = 0;
  const save = () => {
    draft.updatedAt = new Date().toISOString();
    clearTimeout(saveT);
    saveT = window.setTimeout(() => app.persist(), 400);
  };
  let attempt: Attempt | null = null;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(tick);
    clearTimeout(saveT);
    app.persist();
    window.removeEventListener("keydown", onKey, true);
    if (!opts.host) closeModal(root);
    opts.onDone?.(attempt);
  };

  const answered = () => qs.filter((q) => (draft.answers[q.id] ?? "").trim() !== "").length;
  const label = test.scope === "chapter" ? t("t_chapter") : test.scope === "subject" ? t("chk_title") : test.scope === "exam" ? t("ex_title") : t("t_topic");

  // Часы для частей КР: идут, пока тест открыт; время сохраняется вместе с ответами.
  const fmt = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor(sec / 60) % 60).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  const timerHTML = () => test.minutes ? `<span class="t-timer ${(draft.elapsed ?? 0) > test.minutes * 60 ? "over" : ""}">⏱ ${fmt(draft.elapsed ?? 0)} / ${fmt(test.minutes * 60)}</span>` : "";
  let graded = false;
  const tick = window.setInterval(() => {
    if (closed || !document.body.contains(root)) return clearInterval(tick);
    if (document.hidden || graded || !test.minutes) return;
    draft.elapsed = (draft.elapsed ?? 0) + 1;
    const el = root.querySelector(".t-timer");
    if (el) {
      el.textContent = `⏱ ${fmt(draft.elapsed)} / ${fmt(test.minutes * 60)}`;
      el.classList.toggle("over", draft.elapsed > test.minutes * 60);
    }
    if (draft.elapsed % 15 === 0) save();
  }, 1000);

  function shell(body: string) {
    const n = answered();
    root.innerHTML = `
      <div class="sheet test paged">
        <header class="t-head">
          <div class="t-title">
            <div class="muted small">${esc(label)} · ${esc(t("t_threshold"))} ${Math.round(test.passThreshold * 100)}%</div>
            ${opts.host && test.scope !== "exam" ? "" : `<h2>${esc(node?.title ?? v.subjects.find((s) => s.id === test.nodeId)?.title)}</h2>`}
          </div>
          ${timerHTML()}
          <button class="btn ghost t-close" title="Esc">${esc(opts.host ? t("t_pause") : "✕")}</button>
        </header>
        <div class="progress"><i style="width:${(n / qs.length) * 100}%"></i></div>
        <div class="muted small t-count">${esc(t("chk_answered"))} ${n} / ${qs.length}${n && n < qs.length ? ` · ${esc(t("t_saved"))}` : ""}</div>
        ${body}
      </div>`;
    root.querySelector(".t-close")!.addEventListener("click", close);
  }

  /* ── Вопрос ── */
  function show(i: number) {
    draft.idx = i;
    save();
    const q = qs[i];
    const prev = i > 0 ? qs[i - 1] : undefined;
    const sameCase = !!q.context && prev?.context === q.context;
    const val = draft.answers[q.id] ?? "";
    const left = qs.length - answered();
    shell(`
      ${q.context ? `<div class="t-case ${sameCase ? "cont" : ""}"><div class="lbl">📋 ${esc(t("t_case"))}</div><div class="md">${md(q.context)}</div></div>` : ""}
      <div class="t-q">
        <div class="t-qh"><span class="t-num">${i + 1}</span><span class="vec v-${esc(q.vector)}">${esc(t("v_" + q.vector))}</span>
          ${q.targetNodeIds.length && test.scope !== "topic" ? `<span class="muted small">${esc(v.nodes.find((n) => n.id === q.targetNodeIds[0])?.title ?? "")}</span>` : ""}</div>
        <div class="md t-prompt">${md(q.prompt)}</div>
        <div class="t-in">${inputFor(q, val)}</div>
      </div>
      <div class="t-dots">${qs.map((x, j) => `<button class="dot-b ${j === i ? "on" : ""} ${(draft.answers[x.id] ?? "").trim() ? "has" : ""}" data-j="${j}" title="${j + 1}"></button>`).join("")}</div>
      <footer class="t-nav">
        <button class="btn ghost prev" ${i === 0 ? "disabled" : ""}>← ${esc(t("ls_prev"))}</button>
        <span class="spacer"></span>
        ${i < qs.length - 1 ? `<button class="btn primary big next">${esc(t("continue"))} →</button>` : ""}
        ${i === qs.length - 1 || left === 0 ? `<button class="btn ${i === qs.length - 1 ? "primary big" : ""} submit">${esc(t("submit"))}${left ? ` (${esc(t("t_unanswered"))}: ${left})` : ""}</button>` : ""}
      </footer>`);
    const set = (s: string) => {
      draft.answers[q.id] = s;
      save();
      const n = answered();
      root.querySelector<HTMLElement>(".progress i")!.style.width = (n / qs.length) * 100 + "%";
      root.querySelector(".t-count")!.textContent = `${t("chk_answered")} ${n} / ${qs.length}`;
      root.querySelector(`.dot-b[data-j="${i}"]`)!.classList.toggle("has", s.trim() !== "");
    };
    root.querySelectorAll<HTMLButtonElement>(".opt-btn").forEach((b) => b.addEventListener("click", () => {
      root.querySelectorAll(".opt-btn").forEach((x) => x.classList.toggle("picked", x === b));
      set(b.dataset.i!);
    }));
    const inp = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(".t-in input, .t-in textarea");
    inp?.addEventListener("input", () => set(inp.value));
    setTimeout(() => inp?.focus(), 30);
    root.querySelector(".prev")?.addEventListener("click", () => show(i - 1));
    root.querySelector(".next")?.addEventListener("click", () => show(i + 1));
    root.querySelector(".submit")?.addEventListener("click", grade);
    root.querySelectorAll<HTMLElement>(".dot-b").forEach((d) => d.addEventListener("click", () => show(Number(d.dataset.j))));
    root.querySelector(".t-q")?.scrollIntoView({ block: "nearest" });
  }

  function inputFor(q: Question, val: string) {
    if (q.kind === "choice")
      return (q.options ?? []).map((o, j) => `<button class="opt-btn ${val === String(j) ? "picked" : ""}" data-i="${j}"><kbd>${j + 1}</kbd><span>${md(o, true)}</span></button>`).join("");
    if (q.kind === "number") return `<input class="num-in" inputmode="decimal" placeholder="${esc(t("ls_your_answer"))}" value="${esc(val)}">`;
    return `<textarea rows="5" placeholder="${esc(t("ls_your_answer"))}">${esc(val)}</textarea>`;
  }

  /* ── Проверка ── */
  async function grade() {
    graded = true;
    const results: Attempt["results"] = [];
    const needSelf: Question[] = [];
    shell(`<div class="t-grading">${esc(t("grading"))}</div>`);
    for (const q of qs) {
      const ans = (draft.answers[q.id] ?? "").trim();
      if (!ans) results.push({ questionId: q.id, correct: false, feedback: t("t_no_answer") });
      else if (q.kind === "choice") results.push({ questionId: q.id, correct: Number(ans) === Number(q.answer) });
      else if (q.kind === "number") results.push({ questionId: q.id, correct: !!numMatch(ans, q.answer, q.tolerance) });
      else if (app.settings.provider !== "none") {
        try {
          const out = await complete(app.settings, GRADE_PROMPT, [
            { role: "user", content: `${q.context ? `Кейс: ${q.context}\n` : ""}Вопрос: ${q.prompt}\nЭталон: ${q.answer}\nКритерии: ${q.rubric ?? "-"}\nОтвет студента: ${ans}` },
          ], 400);
          const j = extractJson<{ correct: boolean; feedback?: string }>(out);
          results.push({ questionId: q.id, correct: !!j.correct, feedback: j.feedback });
        } catch {
          needSelf.push(q);
          results.push({ questionId: q.id, correct: false });
        }
      } else {
        needSelf.push(q);
        results.push({ questionId: q.id, correct: false });
      }
    }
    if (needSelf.length) return selfGrade(results, needSelf);
    finish(results);
  }

  // Без ИИ: открытые ответы человек сверяет с эталоном сам.
  function selfGrade(results: Attempt["results"], list: Question[]) {
    shell(`
      <p class="muted">${esc(t("self_check"))}</p>
      ${list.map((q) => `<div class="t-self" data-q="${esc(q.id)}">
        <div class="md">${md(q.prompt)}</div>
        <div class="t-two"><div><div class="lbl">${esc(t("t_yours"))}</div><div class="md">${esc(draft.answers[q.id])}</div></div>
        <div><div class="lbl">${esc(t("reference"))}</div><div class="md">${md(String(q.answer))}${q.rubric ? `<p class="muted small">${esc(q.rubric)}</p>` : ""}</div></div></div>
        <div class="t-mark"><button class="btn no">✘ ${esc(t("chk_wrong"))}</button><button class="btn yes">✔ ${esc(t("correct"))}</button></div>
      </div>`).join("")}
      <footer class="t-nav"><span class="spacer"></span><button class="btn primary big t-done" disabled>${esc(t("t_confirm"))}</button></footer>`);
    const marks = new Map<string, boolean>();
    root.querySelectorAll<HTMLElement>(".t-self").forEach((box) => {
      const id = box.dataset.q!;
      const pick = (ok: boolean) => {
        marks.set(id, ok);
        box.classList.toggle("ok", ok);
        box.classList.toggle("bad", !ok);
        root.querySelector<HTMLButtonElement>(".t-done")!.disabled = marks.size < list.length;
      };
      box.querySelector(".yes")!.addEventListener("click", () => pick(true));
      box.querySelector(".no")!.addEventListener("click", () => pick(false));
    });
    root.querySelector(".t-done")!.addEventListener("click", () => {
      for (const [id, ok] of marks) results.find((r) => r.questionId === id)!.correct = ok;
      finish(results);
    });
  }

  async function finish(results: Attempt["results"]) {
    const a = recordAttempt(v, app.settings, test, results);
    attempt = a;
    const spent = draft.elapsed ?? 0;
    delete v.drafts![test.id];
    await app.persist();
    const wrong = results.filter((r) => !r.correct);
    const weak = a.weakNodeIds.map((id) => v.nodes.find((n) => n.id === id)?.title ?? id);
    shell(`
      <div class="t-result ${a.passed ? "pass" : "fail"}">
        <div class="big-score">${Math.round(a.score * 100)}%</div>
        <b>${a.passed ? "★ " + esc(t("passed")) : esc(t("failed"))}</b>
        <div class="muted">${results.length - wrong.length} / ${results.length} ${esc(t("chk_right"))}${test.minutes ? ` · ⏱ ${fmt(spent)}` : ""}</div>
        ${weak.length ? `<div class="muted">${esc(t("weak_nodes"))}: ${weak.map(esc).join(", ")}</div>` : ""}
      </div>
      ${wrong.length ? `<h3>${esc(t("t_mistakes"))}</h3>${wrong.map((r) => {
        const q = qs.find((x) => x.id === r.questionId)!;
        const ref = q.kind === "choice" ? q.options?.[Number(q.answer)] ?? "" : String(q.answer);
        const mine = draft.answers[q.id] ?? "";
        const mineTxt = q.kind === "choice" && mine !== "" ? q.options?.[Number(mine)] ?? mine : mine;
        return `<details class="t-wrong"><summary><span class="t-num">${qs.indexOf(q) + 1}</span> ${md(q.prompt.split("\n")[0], true)}</summary>
          <div class="t-two"><div><div class="lbl">${esc(t("t_yours"))}</div><div class="md">${mineTxt ? md(mineTxt, true) : "—"}</div></div>
          <div><div class="lbl">${esc(t("reference"))}</div><div class="md">${md(ref, true)}</div></div></div>${r.feedback ? `<p class="muted">${esc(r.feedback)}</p>` : ""}</details>`;
      }).join("")}` : ""}
      <footer class="t-nav"><span class="spacer"></span><button class="btn primary big fin">${esc(opts.host ? t("continue") : t("close"))}</button></footer>`);
    root.querySelector(".t-close")!.remove();
    root.querySelector(".fin")!.addEventListener("click", () => {
      close();
      app.rerender();
      if (a.weakNodeIds.length) app.map.flash(a.weakNodeIds);
    });
  }

  // Клавиши: 1–9 — вариант, Enter — дальше, Esc — пауза (ответы сохранены).
  function onKey(e: KeyboardEvent) {
    if (closed || !document.body.contains(root)) return window.removeEventListener("keydown", onKey, true);
    const typing = (e.target as HTMLElement).closest("textarea");
    if (e.key === "Escape" && !opts.host) {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && (e.target as HTMLElement).closest("a, summary, button:not(.opt-btn)")) {
      return; // фокус на своей кнопке или ссылке: Enter нажимает её, а не «Дальше»
    } else if (e.key === "Enter" && !typing && !e.shiftKey) {
      const b = root.querySelector<HTMLButtonElement>(".next") ?? null;
      if (b) { e.preventDefault(); b.click(); }
    } else if (!typing && !(e.target as HTMLElement).closest("input") && /^[1-9]$/.test(e.key)) {
      root.querySelector<HTMLButtonElement>(`.opt-btn[data-i="${Number(e.key) - 1}"]`)?.click();
    }
  }
  window.addEventListener("keydown", onKey, true);

  if (answered() > 0) app.toast(t("t_resumed"));
  show(draft.idx);
}
