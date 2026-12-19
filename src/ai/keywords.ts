// Первый фильтр связей — по ключевым словам, без ИИ.
// Находит предложения-кандидаты; какой это тип связи, окончательно решает ИИ.
//
// prereq: текст ссылается на уже пройденное → запирает тему.
// link:   текст говорит, что что-то используется «с помощью» другого → боковая связь.

// Список маркеров общий с MCP-сервером — правь в markers.json.
import markers from "./markers.json";

export const PREREQ_MARKERS: string[] = markers.prereq;
export const LINK_MARKERS: string[] = markers.link;

export interface Candidate {
  sentence: string;
  marker: string;
  guess: "prereq" | "link";
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+(?=[A-ZÄÖÜА-ЯЁ0-9„"«(])/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
}

export function findCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  for (const s of splitSentences(text)) {
    const low = s.toLowerCase();
    const p = PREREQ_MARKERS.find((m) => low.includes(m));
    if (p) {
      out.push({ sentence: s, marker: p, guess: "prereq" });
      continue;
    }
    const l = LINK_MARKERS.find((m) => low.includes(m));
    if (l) out.push({ sentence: s, marker: l, guess: "link" });
  }
  return out;
}
