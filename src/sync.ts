// Карту пишут двое: приложение и MCP-сервер. Перед записью приложение подмешивает чужие
// изменения (трёхстороннее слияние), а не затирает файл своей копией из памяти.
import type { Test, Vault } from "./types";

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (x: unknown): string | null => {
  if (!isObj(x)) return null;
  if (typeof x.id === "string") return x.id;
  return typeof x.at === "string" && typeof x.role === "string" ? x.role + x.at : null;
};
const keyed = (x: unknown): x is unknown[] => Array.isArray(x) && x.every((i) => keyOf(i) !== null);

/**
 * base — что было на диске при прошлой синхронизации, mine — в памяти, theirs — на диске сейчас.
 * Объекты из mine обновляются на месте: открытые уроки и тесты держат на них ссылки.
 * Если одно и то же значение поменяли оба, побеждает приложение.
 */
export function merge3(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(theirs, base)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const r = merge3(b[k], mine[k], theirs[k]);
      if (r === undefined) delete mine[k];
      else mine[k] = r;
    }
    return mine;
  }
  if (keyed(mine) && keyed(theirs)) {
    const map = (a: unknown) => new Map((keyed(a) ? a : []).map((i) => [keyOf(i)!, i]));
    const b = map(base), m = map(mine), t = map(theirs);
    const out = [...new Set([...t.keys(), ...m.keys()])]
      .map((k) => merge3(b.get(k), m.get(k), t.get(k)))
      .filter((x) => x !== undefined);
    mine.splice(0, mine.length, ...out);
    return mine;
  }
  return same(mine, base) ? theirs : mine;
}

/** Тест переписали: ответы на изменившиеся вопросы больше ничего не значат. */
export function dropStaleAnswers(v: Vault, old: Test | undefined, next: Test) {
  if (!old) return;
  const sig = (q: Test["questions"][number]) => JSON.stringify([q.kind, q.prompt, q.options, q.answer]);
  const now = new Map(next.questions.map((q) => [q.id, sig(q)]));
  const stale = old.questions.filter((q) => now.get(q.id) !== sig(q)).map((q) => q.id);
  for (const id of stale) {
    delete v.drafts?.[next.id]?.answers[id];
    if (next.scope === "subject") delete v.placement?.[next.nodeId]?.answers[id];
  }
}
