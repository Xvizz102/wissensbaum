import type { KNode, Subject } from "./types";

// Раскладка «звёздной карты»: каждый предмет — созвездие вокруг своего центра,
// главы — яркие звёзды первого кольца, темы и их ветки расходятся лучами наружу.
// Угловой сектор узла пропорционален числу листьев в его поддереве,
// поэтому ветки не налезают друг на друга.

export interface Pt { x: number; y: number }

export interface StarLayout {
  pos: Map<string, Pt>;
  centers: Map<string, Pt & { r: number }>;
}

const RING = 150;

/** Детерминированный «шум» по id, чтобы созвездия выглядели живыми, но не прыгали. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

export function starLayout(nodes: KNode[], subjects: Subject[]): StarLayout {
  const ids = new Set(nodes.map((n) => n.id));
  const kids = new Map<string, KNode[]>();
  for (const n of nodes) {
    if (n.parentId && ids.has(n.parentId)) {
      if (!kids.has(n.parentId)) kids.set(n.parentId, []);
      kids.get(n.parentId)!.push(n);
    }
  }
  const leaves = new Map<string, number>();
  const depthOf = new Map<string, number>();
  const count = (n: KNode, d: number): number => {
    depthOf.set(n.id, d);
    const c = kids.get(n.id) ?? [];
    const v = c.length ? c.reduce((s, k) => s + count(k, d + 1), 0) : 1;
    leaves.set(n.id, v);
    return v;
  };

  // Сначала раскладываем каждое созвездие вокруг (0,0) и меряем его радиус.
  const local = new Map<string, { pos: Map<string, Pt>; r: number }>();
  const subjOrder = subjects.filter((s) => nodes.some((n) => n.subjectId === s.id));
  for (const s of subjOrder) {
    const roots = nodes.filter((n) => n.subjectId === s.id && !(n.parentId && ids.has(n.parentId)));
    roots.forEach((r) => count(r, 0));
    const pos = new Map<string, Pt>();
    let maxR = 0;
    const single = roots.length === 1;
    const total = roots.reduce((t, r) => t + leaves.get(r.id)!, 0) || 1;
    const rot = hash(s.id) * Math.PI * 2;

    const place = (n: KNode, a0: number, a1: number, depth: number) => {
      const mid = (a0 + a1) / 2;
      const j = hash(n.id);
      const radius = single ? depth * RING : (depth + 1) * RING;
      const r = radius === 0 ? 0 : radius + (j - 0.5) * 36;
      const a = mid + (j - 0.5) * Math.min(0.25, (a1 - a0) * 0.3);
      const p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
      pos.set(n.id, p);
      maxR = Math.max(maxR, r);
      const c = kids.get(n.id) ?? [];
      const sum = c.reduce((t, k) => t + leaves.get(k.id)!, 0) || 1;
      // Ребёнку не даём сектор шире ~120°, чтобы ветки шли лучом, а не кольцом вокруг.
      const span = radius === 0 ? a1 - a0 : Math.min(a1 - a0, (Math.PI * 2) / 3);
      let cur = mid - span / 2;
      for (const k of c) {
        const w = (span * leaves.get(k.id)!) / sum;
        place(k, cur, cur + w, depth + 1);
        cur += w;
      }
    };

    let cur = rot;
    for (const r of roots) {
      const w = (Math.PI * 2 * leaves.get(r.id)!) / total;
      place(r, cur, cur + w, 0);
      cur += w;
    }
    local.set(s.id, { pos, r: maxR + RING * 0.8 });
  }

  // Созвездия — по кругу вокруг общего центра, на расстоянии, чтобы не перекрывались.
  const out: StarLayout = { pos: new Map(), centers: new Map() };
  const k = subjOrder.length;
  const maxR = Math.max(...[...local.values()].map((l) => l.r), RING);
  const ringR = k <= 1 ? 0 : (maxR * 0.85) / Math.sin(Math.PI / k);
  subjOrder.forEach((s, i) => {
    const a = (i / Math.max(1, k)) * Math.PI * 2 - Math.PI / 2;
    const c = { x: Math.cos(a) * ringR, y: Math.sin(a) * ringR };
    const l = local.get(s.id)!;
    out.centers.set(s.id, { ...c, r: l.r });
    for (const [id, p] of l.pos) out.pos.set(id, { x: c.x + p.x, y: c.y + p.y });
  });
  return out;
}
