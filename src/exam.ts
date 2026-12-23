import type { Test, Vault } from "./types";
import { isMastered } from "./progress";

// Итоговая КР в центре дерева: по части на предмет (тест scope="exam", nodeId = предмет).
// Открывается, когда закрыты все темы и главы, у которых есть контрольная или итоговый тест.

export function examParts(v: Vault): Test[] {
  const order = new Map(v.subjects.map((s, i) => [s.id, i]));
  return v.tests.filter((t) => t.scope === "exam").sort((a, b) => (order.get(a.nodeId) ?? 99) - (order.get(b.nodeId) ?? 99));
}

/** Сколько контрольных уже сдано из нужных для допуска. */
export function examGate(v: Vault) {
  const req = v.tests.filter((t) => t.scope === "topic" || t.scope === "chapter");
  const nodes = req.map((t) => v.nodes.find((n) => n.id === t.nodeId)).filter((n) => !!n && !n.support);
  const done = nodes.filter((n) => isMastered(n!)).length;
  const bySubject = v.subjects.map((s) => {
    const own = nodes.filter((n) => n!.subjectId === s.id);
    return { subject: s, done: own.filter((n) => isMastered(n!)).length, total: own.length };
  }).filter((x) => x.total > 0);
  return { done, total: nodes.length, open: nodes.length > 0 && done === nodes.length, bySubject };
}

export function partState(v: Vault, t: Test) {
  const last = [...v.attempts].reverse().find((a) => a.testId === t.id);
  const draft = v.drafts?.[t.id];
  const got = draft ? Object.values(draft.answers).filter((x) => x.trim()).length : 0;
  return { last, passed: !!last?.passed, inProgress: !!draft && got > 0, got };
}

export function examStatus(v: Vault): "locked" | "available" | "mastered" | "none" {
  const parts = examParts(v);
  if (!parts.length) return "none";
  if (parts.every((p) => partState(v, p).passed)) return "mastered";
  return examGate(v).open ? "available" : "locked";
}
