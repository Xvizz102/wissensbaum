import type { KNode, PlacementState, Question, Settings, Test, Vault } from "./types";
import { descendantsOf, isMastered } from "./progress";

/** Проверочный тест предмета (scope = "subject", nodeId = id предмета). */
export function placementTest(v: Vault, subjectId: string): Test | undefined {
  return v.tests.find((t) => t.scope === "subject" && t.nodeId === subjectId);
}

export function placementState(v: Vault, subjectId: string): PlacementState {
  v.placement ??= {};
  return (v.placement[subjectId] ??= { answers: {}, closed: [], updatedAt: new Date().toISOString() });
}

/** Вопросы теста, которые относятся к темам этого предмета, в порядке прохождения. */
export function placementQuestions(v: Vault, test: Test): Question[] {
  const ids = new Set(v.nodes.filter((n) => n.subjectId === test.nodeId).map((n) => n.id));
  return test.questions.filter((q) => q.targetNodeIds.length && q.targetNodeIds.every((id) => ids.has(id)));
}

/** Следующий вопрос: первый без ответа, чья тема ещё не закрыта. */
export function nextQuestion(v: Vault, test: Test): Question | undefined {
  const st = placementState(v, test.nodeId);
  return placementQuestions(v, test).find((q) => {
    if (q.id in st.answers) return false;
    return !q.targetNodeIds.every((id) => {
      const n = v.nodes.find((x) => x.id === id);
      return n && isMastered(n);
    });
  });
}

function master(n: KNode, s: Settings, now: string, closed: KNode[]) {
  if (isMastered(n)) return;
  n.masteredAt = now;
  n.weak = false;
  n.reviewIntervalDays = s.firstReviewDays;
  closed.push(n);
}

/**
 * Записать ответ. Тема закрывается, когда отвечены все её вопросы
 * и доля верных не ниже порога теста (passThreshold, обычно 0.8).
 * Ошибка тему не портит. Глава (и тема-ствол с ветками) закрывается сама,
 * когда закрыто всё внутри. Возвращает только что закрытые узлы.
 */
export function answerPlacement(v: Vault, s: Settings, test: Test, q: Question, correct: boolean): KNode[] {
  const st = placementState(v, test.nodeId);
  st.answers[q.id] = correct;
  st.updatedAt = new Date().toISOString();
  const now = st.updatedAt;
  const closed: KNode[] = [];
  const qs = placementQuestions(v, test);

  for (const id of q.targetNodeIds) {
    const n = v.nodes.find((x) => x.id === id);
    if (!n) continue;
    const own = qs.filter((x) => x.targetNodeIds.includes(id));
    if (topicPassed(own, st.answers, test.passThreshold) && (n.kind !== "chapter" || descendantsOf(v, id).every(isMastered))) master(n, s, now, closed);
  }

  // Подняться вверх: глава закрыта, если закрыто всё внутри.
  for (const n of [...closed]) {
    let p = n.parentId ? v.nodes.find((x) => x.id === n.parentId) : undefined;
    while (p && !isMastered(p)) {
      const ds = descendantsOf(v, p.id);
      const ownQs = qs.filter((x) => x.targetNodeIds.includes(p!.id));
      const ownOk = !ownQs.length || topicPassed(ownQs, st.answers, test.passThreshold);
      if (!ds.length || !ds.every(isMastered) || !ownOk) break;
      master(p, s, now, closed);
      p = p.parentId ? v.nodes.find((x) => x.id === p!.parentId) : undefined;
    }
  }
  for (const n of closed) if (!st.closed.includes(n.id)) st.closed.push(n.id);
  return closed;
}

function topicPassed(own: Question[], answers: Record<string, boolean>, threshold: number): boolean {
  if (!own.length || own.some((x) => !(x.id in answers))) return false;
  const ok = own.filter((x) => answers[x.id]).length;
  return ok / own.length >= (threshold || 0.8) - 1e-9;
}

export function resetPlacement(v: Vault, subjectId: string) {
  if (v.placement) delete v.placement[subjectId];
}

export function placementSummary(v: Vault, subjectId: string) {
  const test = placementTest(v, subjectId);
  const topics = v.nodes.filter((n) => n.subjectId === subjectId && n.kind === "topic" && !n.support);
  const mastered = topics.filter(isMastered).length;
  if (!test) return { test, topics: topics.length, mastered, total: 0, answered: 0, correct: 0 };
  const qs = placementQuestions(v, test);
  const st = v.placement?.[subjectId];
  const answered = qs.filter((q) => st && q.id in st.answers).length;
  const correct = qs.filter((q) => st?.answers[q.id] === true).length;
  return { test, topics: topics.length, mastered, total: qs.length, answered, correct };
}
