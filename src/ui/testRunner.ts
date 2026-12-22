import type { App } from "../app";
import { closeModal, dismissable, el, esc } from "../app";
import { t } from "../i18n";
import { recordAttempt } from "../progress";
import { complete, extractJson } from "../ai/providers";
import { GRADE_PROMPT } from "../ai/prompts";
import { md } from "../md";
import type { Attempt, Test } from "../types";

/** Комплексный тест: вопросы с разных векторов, затем проверка и подсветка просевших узлов. */
export function openTest(app: App, test: Test, opts: { host?: HTMLElement; onDone?: (a: Attempt | null) => void } = {}) {
  const node = app.vault.nodes.find((n) => n.id === test.nodeId);
  const modal = opts.host ? el("div", "inline-test") : el("div", "modal full");
  let attempt: Attempt | null = null;
  const qs = test.questions;
  const vectors = [...new Set(qs.map((q) => q.vector))];

  modal.innerHTML = `
    <div class="sheet test">
      <header>
        <div>
          <div class="muted">${test.scope === "chapter" ? "Итоговый тест главы" : "Контрольная по теме"} · порог ${Math.round(test.passThreshold * 100)}%</div>
          <h2>${esc(node?.title)}</h2>
          <div class="vectors">${vectors.map((v) => `<span class="vec v-${v}">${t("v_" + v)}</span>`).join("")}</div>
          <div class="progress"><i style="width:0%"></i></div>
          <div class="muted answered">0 / ${qs.length}</div>
        </div>
        ${opts.host ? "" : `<button class="btn ghost x">✕</button>`}
      </header>
      <form>
        ${qs.map((q, i) => `
          <fieldset data-q="${esc(q.id)}">
            <legend><span class="vec v-${q.vector}">${t("v_" + q.vector)}</span> ${i + 1}.</legend>
            <div class="qp">${md(q.prompt)}</div>
            ${q.kind === "choice"
              ? (q.options ?? []).map((o, j) => `<label class="opt"><input type="radio" name="${esc(q.id)}" value="${j}"> <span>${md(o, true)}</span></label>`).join("")
              : `<textarea name="${esc(q.id)}" rows="3"></textarea>`}
            <div class="verdict"></div>
          </fieldset>`).join("")}
        <footer><span class="status"></span><button class="btn primary" type="submit">${t("submit")}</button></footer>
      </form>
    </div>`;
  const close = () => {
    if (opts.host) return opts.onDone?.(attempt);
    closeModal(modal);
    opts.onDone?.(attempt);
  };
  if (opts.host) {
    opts.host.innerHTML = "";
    opts.host.appendChild(modal);
  } else {
    document.body.appendChild(modal);
    modal.querySelector(".x")!.addEventListener("click", close);
    // Esc закрывает тест, клик мимо — нет (чтобы не потерять ответы случайно).
    dismissable(modal, () => {});
    window.addEventListener("keydown", function onEsc(e) {
      if (!document.body.contains(modal)) return window.removeEventListener("keydown", onEsc);
      if (e.key === "Escape" && !form.querySelector("textarea:focus")) close();
    });
  }
  const form = modal.querySelector("form")!;
  // Полоска прогресса: сколько вопросов уже с ответом.
  const bar = modal.querySelector<HTMLElement>(".progress i")!;
  const cnt = modal.querySelector<HTMLElement>(".answered")!;
  form.addEventListener("input", () => {
    const fd = new FormData(form);
    const n = qs.filter((q) => String(fd.get(q.id) ?? "").trim()).length;
    bar.style.width = (n / qs.length) * 100 + "%";
    cnt.textContent = `${n} / ${qs.length}`;
  });
  const status = modal.querySelector<HTMLSpanElement>(".status")!;

  let selfMode: { results: Attempt["results"]; ids: string[] } | null = null;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (selfMode) {
      // второй шаг: человек сам отметил открытые ответы
      for (const id of selfMode.ids) {
        const cb = form.querySelector<HTMLInputElement>(`[data-self="${CSS.escape(id)}"]`)!;
        selfMode.results.find((r) => r.questionId === id)!.correct = cb.checked;
      }
      const r = selfMode.results;
      selfMode = null;
      return finish(r);
    }
    const submitBtn = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    submitBtn.disabled = true;
    status.textContent = t("grading");
    const fd = new FormData(form);
    const results: Attempt["results"] = [];
    const needSelf: string[] = [];

    for (const q of qs) {
      const ans = String(fd.get(q.id) ?? "").trim();
      if (q.kind === "choice") {
        results.push({ questionId: q.id, correct: ans !== "" && Number(ans) === Number(q.answer) });
      } else if (app.settings.provider !== "none" && ans) {
        try {
          const out = await complete(app.settings, GRADE_PROMPT, [
            { role: "user", content: `Вопрос: ${q.prompt}\nЭталон: ${q.answer}\nКритерии: ${q.rubric ?? "-"}\nОтвет студента: ${ans}` },
          ], 400);
          const j = extractJson<{ correct: boolean; feedback?: string }>(out);
          results.push({ questionId: q.id, correct: !!j.correct, feedback: j.feedback });
        } catch (err) {
          needSelf.push(q.id);
          results.push({ questionId: q.id, correct: false, feedback: (err as Error).message });
        }
      } else if (!ans) {
        results.push({ questionId: q.id, correct: false, feedback: "Нет ответа" });
      } else {
        needSelf.push(q.id);
        results.push({ questionId: q.id, correct: false });
      }
    }

    // Без ИИ: показываем эталон и даём отметить самому.
    if (needSelf.length) {
      status.textContent = t("self_check");
      for (const id of needSelf) {
        const q = qs.find((q) => q.id === id)!;
        const fs = form.querySelector<HTMLElement>(`fieldset[data-q="${CSS.escape(id)}"] .verdict`)!;
        fs.innerHTML = `<div class="ref"><b>${t("reference")}:</b> ${md(String(q.answer), true)}${q.rubric ? `<br><i>${esc(q.rubric)}</i>` : ""}</div>
          <label class="opt"><input type="checkbox" data-self="${esc(id)}"> ${t("correct")}</label>`;
      }
      submitBtn.disabled = false;
      submitBtn.textContent = "Подтвердить";
      selfMode = { results, ids: needSelf };
      return;
    }
    finish(results);
  });

  async function finish(results: Attempt["results"]) {
    const a = recordAttempt(app.vault, app.settings, test, results);
    attempt = a;
    await app.persist();
    for (const r of results) {
      const q = qs.find((q) => q.id === r.questionId)!;
      const box = form.querySelector<HTMLElement>(`fieldset[data-q="${CSS.escape(r.questionId)}"]`)!;
      box.classList.add(r.correct ? "ok" : "bad");
      box.querySelector(".verdict")!.innerHTML =
        `${r.correct ? "✔" : "✘"} ${esc(r.feedback ?? "")}${!r.correct ? `<div class="ref"><b>${t("reference")}:</b> ${md(String(q.kind === "choice" ? q.options?.[Number(q.answer)] ?? "" : q.answer), true)}</div>` : ""}`;
    }
    const weakTitles = a.weakNodeIds.map((id) => app.vault.nodes.find((n) => n.id === id)?.title ?? id);
    const footer = form.querySelector("footer")!;
    footer.innerHTML = `<div class="result ${a.passed ? "pass" : "fail"}">
        <b>${a.passed ? "★ " + t("passed") : t("failed")}</b> · ${Math.round(a.score * 100)}%
        ${weakTitles.length ? `<div>${t("weak_nodes")}: ${weakTitles.map(esc).join(", ")}</div>` : ""}
      </div><button class="btn primary" type="button">${t("close")}</button>`;
    footer.querySelector("button")!.textContent = opts.host ? t("continue") : t("close");
    footer.querySelector("button")!.addEventListener("click", () => {
      close();
      app.rerender();
      if (a.weakNodeIds.length) app.map.flash(a.weakNodeIds);
    });
  }
}
