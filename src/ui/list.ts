import type { App } from "../app";
import { esc } from "../app";
import { t } from "../i18n";
import { statusOf } from "../progress";

/** Общий список: все узлы, поиск, и где тема подключается к другим предметам. */
export function renderList(root: HTMLElement, app: App) {
  root.innerHTML = `<input class="search" placeholder="${esc(t("search"))}"><div class="list-body"></div>`;
  const input = root.querySelector<HTMLInputElement>(".search")!;
  const body = root.querySelector<HTMLDivElement>(".list-body")!;
  const draw = () => {
    const q = input.value.toLowerCase();
    const v = app.vault;
    body.innerHTML = v.subjects
      .map((s) => {
        const nodes = v.nodes.filter(
          (n) => n.subjectId === s.id && (!q || n.title.toLowerCase().includes(q) || n.keywords.some((k) => k.toLowerCase().includes(q))),
        );
        if (!nodes.length) return "";
        return `<section><h3 style="color:${s.color}">${esc(s.title)}</h3>${nodes
          .map((n) => {
            const st = statusOf(v, n);
            const cross = v.edges
              .filter((e) => e.type === "link" && (e.from === n.id || e.to === n.id))
              .map((e) => v.nodes.find((x) => x.id === (e.from === n.id ? e.to : e.from)))
              .filter((x) => x && x.subjectId !== n.subjectId);
            return `<div class="li ${n.kind === "chapter" ? "chap" : n.support ? "sup" : ""}" data-go="${esc(n.id)}">
              <span class="dot st-${st}"></span>
              <span class="${n.kind === "chapter" ? "ch" : ""}">${esc(n.title)}</span>
              <span class="muted">${t(st)}</span>
              ${cross.length ? `<span class="cross">⇢ ${cross.map((x) => `${esc(v.subjects.find((s) => s.id === x!.subjectId)?.title)}: ${esc(x!.title)}`).join(" · ")}</span>` : ""}
            </div>`;
          })
          .join("")}</section>`;
      })
      .join("");
    body.querySelectorAll<HTMLElement>("[data-go]").forEach((d) => d.addEventListener("click", () => app.select(d.dataset.go!, true)));
  };
  input.addEventListener("input", draw);
  draw();
}
