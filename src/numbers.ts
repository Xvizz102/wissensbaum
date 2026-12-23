/**
 * Все разумные прочтения числа: «1.800» — и 1800 (немецкие тысячи), и 1.8;
 * «1,5» — 1.5; «8 %» — и 8, и 0.08. Ответ засчитывается, если совпало любое.
 */
export function nums(raw: string): number[] {
  const s = raw.trim().replace(/[\s\u00a0']/g, "").replace(/−/g, "-");
  const m = s.match(/-?[\d.,]+(e-?\d+)?/i);
  if (!m) return [];
  const t = m[0];
  const out = new Set<number>();
  const add = (x: string) => {
    const v = parseFloat(x);
    if (Number.isFinite(v)) out.add(v);
  };
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) add(t.replace(/\./g, "").replace(",", ".")); // 1.800 / 1.800,50
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) add(t.replace(/,/g, "")); // 1,800 / 1,800.50
  if (/^-?\d+(,\d+)?$/.test(t)) add(t.replace(",", ".")); // 1,5
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) add(t); // 1.5
  if (!out.size) add(t.replace(/\.(?=.*[.,])/g, "").replace(",", "."));
  if (/%/.test(s)) for (const v of [...out]) out.add(v / 100);
  return [...out];
}

export function numMatch(raw: string, answer: string | number, tol?: number): boolean | null {
  const got = nums(raw);
  if (!got.length) return null;
  const want = typeof answer === "number" ? [answer] : nums(String(answer));
  return want.some((w) => got.some((g) => Math.abs(g - w) <= (tol ?? Math.max(0.01, Math.abs(w) * 1e-3))));
}

