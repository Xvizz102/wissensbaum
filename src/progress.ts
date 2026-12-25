import type { Attempt, KNode, NodeStatus, Settings, Test, Vault } from "./types";
import { uid } from "./store";

const DAY = 86_400_000;

export function isMastered(n: KNode): boolean {
  return !!n.masteredAt;
}

export function isRusty(n: KNode, now = Date.now()): boolean {
  if (!n.masteredAt) return false;
  const due = new Date(n.masteredAt).getTime() + (n.reviewIntervalDays ?? 3) * DAY;
  return now > due;
}

/** Пререквизиты узла: исходящие prereq-рёбра, ведущие В узел. */
export function prereqsOf(v: Vault, id: string): KNode[] {
  const target = v.nodes.find((n) => n.id === id);
  return v.edges
    .filter((e) => e.type === "prereq" && e.to === id)
    .map((e) => v.nodes.find((n) => n.id === e.from))
    // Вспомогательная тема по желанию: основную она не запирает.
    .filter((n): n is KNode => !!n && (!n.support || !!target?.support));
}

export function childrenOf(v: Vault, id: string): KNode[] {
  return v.nodes.filter((n) => n.parentId === id);
}

/** Все темы внутри главы (рекурсивно, с ветвлениями). Вспомогательные темы не в счёт — они по желанию. */
export function descendantsOf(v: Vault, id: string, withSupport = false): KNode[] {
  const out: KNode[] = [];
  const walk = (pid: string) => {
    for (const c of childrenOf(v, pid)) {
      if (c.support && !withSupport) continue;
      out.push(c);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

export function statusOf(v: Vault, n: KNode, now = Date.now()): NodeStatus {
  if (n.weak) return "weak";
  if (isMastered(n)) return isRusty(n, now) ? "rusty" : "mastered";
  if (isLocked(v, n)) return "locked";
  return "available";
}

function isLocked(v: Vault, n: KNode, depth = 0): boolean {
  if (depth > 50) return false;
  // Узел заперт, если не закрыт хоть один пререквизит…
  if (prereqsOf(v, n.id).some((p) => !isMastered(p))) return true;
  // …или заперт родитель (тема внутри запертой главы тоже заперта).
  const parent = n.parentId ? v.nodes.find((x) => x.id === n.parentId) : undefined;
  if (parent) {
    if (parent.kind === "topic" && !isMastered(parent)) return true; // ветка открывается после ствола
    if (isLocked(v, parent, depth + 1)) return true;
  }
  return false;
}

/** Можно ли сдавать итоговый тест главы: все темы внутри закрыты. */
export function chapterTestReady(v: Vault, chapter: KNode): boolean {
  const ds = descendantsOf(v, chapter.id);
  return ds.length > 0 && ds.every(isMastered);
}

export function testFor(v: Vault, nodeId: string): Test | undefined {
  return v.tests.find((t) => t.nodeId === nodeId);
}

/** Подводит итог попытки и обновляет прогресс узлов. */
export function recordAttempt(
  v: Vault,
  s: Settings,
  test: Test,
  results: Attempt["results"],
): Attempt {
  const correct = results.filter((r) => r.correct).length;
  const score = results.length ? correct / results.length : 0;
  const passed = score >= test.passThreshold;

  // Просевшие узлы — только те, на которые били проваленные вопросы.
  const weak = new Set<string>();
  for (const r of results) {
    if (r.correct) continue;
    const q = test.questions.find((q) => q.id === r.questionId);
    q?.targetNodeIds.forEach((id) => weak.add(id));
  }
  // А вот эти узлы тест подтвердил.
  const confirmed = new Set<string>();
  for (const q of test.questions) {
    const r = results.find((r) => r.questionId === q.id);
    if (r?.correct) q.targetNodeIds.forEach((id) => !weak.has(id) && confirmed.add(id));
  }

  const now = new Date().toISOString();
  const target = v.nodes.find((n) => n.id === test.nodeId);

  for (const n of v.nodes) {
    if (weak.has(n.id)) {
      n.weak = true;
      if (n.masteredAt) n.reviewIntervalDays = s.firstReviewDays; // ржавчина сбрасывается к началу
    } else if (confirmed.has(n.id) && n.weak) {
      n.weak = false;
    }
  }

  if (passed && target) {
    const wasMastered = !!target.masteredAt;
    target.weak = false;
    target.masteredAt = now;
    // Интервальное повторение: каждый успешный повтор удлиняет интервал.
    target.reviewIntervalDays = wasMastered
      ? Math.round((target.reviewIntervalDays ?? s.firstReviewDays) * 2.5)
      : s.firstReviewDays;
  }

  const a: Attempt = { id: uid("a"), testId: test.id, at: now, score, passed, results, weakNodeIds: [...weak] };
  v.attempts.push(a);
  return a;
}

export function stats(v: Vault) {
  const now = Date.now();
  const by: Record<NodeStatus, number> = { locked: 0, available: 0, weak: 0, mastered: 0, rusty: 0 };
  for (const n of v.nodes) by[statusOf(v, n, now)]++;
  return by;
}
