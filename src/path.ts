import type { KNode, Vault } from "./types";
import { isMastered, statusOf } from "./progress";

// Порядок прохождения: глава за главой (в порядке карты), внутри главы — темы
// по порядку, ветки сразу после своей родительской темы.

export function chaptersOf(v: Vault, subjectId: string): KNode[] {
  return v.nodes.filter((n) => n.subjectId === subjectId && n.kind === "chapter" && !v.nodes.some((p) => p.id === n.parentId));
}

export function topicsInOrder(v: Vault, chapterId: string): KNode[] {
  const out: KNode[] = [];
  const walk = (pid: string) => {
    for (const c of v.nodes) if (c.parentId === pid) {
      out.push(c);
      walk(c.id);
    }
  };
  walk(chapterId);
  return out;
}

/** Весь путь предмета: глава, её темы, следующая глава… */
export function subjectPath(v: Vault, subjectId: string): KNode[] {
  const out: KNode[] = [];
  for (const ch of chaptersOf(v, subjectId)) out.push(ch, ...topicsInOrder(v, ch.id).filter((x) => !x.support));
  // Темы без главы — в конец, чтобы ничего не потерялось.
  for (const n of v.nodes) if (n.subjectId === subjectId && !n.support && !out.includes(n)) out.push(n);
  return out;
}

export function chapterOf(v: Vault, n: KNode | undefined): KNode | undefined {
  let p = n;
  for (let i = 0; p && p.kind !== "chapter" && i < 50; i++) p = v.nodes.find((x) => x.id === p!.parentId);
  return p?.kind === "chapter" ? p : undefined;
}

/**
 * Что учить дальше в предмете: первая по порядку тема, которая просела,
 * заржавела или доступна и ещё не закрыта. Запертые пропускаем.
 * Если все темы главы закрыты, а глава нет — следующим шагом идёт итоговый тест главы.
 */
export function nextInSubject(v: Vault, subjectId: string): KNode | undefined {
  const now = Date.now();
  for (const n of subjectPath(v, subjectId)) {
    const st = statusOf(v, n, now);
    if (n.kind === "chapter") {
      const ts = topicsInOrder(v, n.id);
      const main = ts.filter((x) => !x.support);
      if (!isMastered(n) && main.length && main.every(isMastered) && st !== "locked") return n;
      continue;
    }
    if (st === "available" || st === "weak") return n;
  }
  return undefined;
}

/** Вспомогательные темы для основной. */
export function supportsOf(v: Vault, id: string): KNode[] {
  return v.nodes.filter((n) => n.support && n.supportFor === id);
}

/** Следующие шаги во всех предметах (по одному на предмет). */
export function nextSteps(v: Vault): KNode[] {
  return v.subjects.map((s) => nextInSubject(v, s.id)).filter((n): n is KNode => !!n);
}

/** Соседи по пути внутри предмета — для кнопок «назад / дальше» в уроке. */
export function neighbours(v: Vault, n: KNode): { prev?: KNode; next?: KNode } {
  const p = subjectPath(v, n.subjectId).filter((x) => x.kind === "topic");
  const i = p.indexOf(n);
  return { prev: i > 0 ? p[i - 1] : undefined, next: i >= 0 ? p[i + 1] : undefined };
}
