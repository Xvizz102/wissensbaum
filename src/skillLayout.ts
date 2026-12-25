import type { KNode, Vault } from "./types";
import { chaptersOf } from "./path";

// Раскладка «дерева прокачки»: в центре старт, от него лучами расходятся предметы.
// Каждая глава — крупный узел, вокруг неё дугой стоят её темы по порядку.
// Путь идёт: старт → глава 1 → тема 1 → тема 2 → … → последняя тема → глава 2 → …
// Ветки темы уходят от неё наружу короткими отростками.

export interface Pt { x: number; y: number }
export interface PathEdge { from: string; to: string }
export interface SkillLayout {
  pos: Map<string, Pt>;
  path: PathEdge[];
  /** Вспомогательная тема → основная. */
  support: PathEdge[];
  /** Где подписать предмет: у начала его луча. */
  labels: { subjectId: string; x: number; y: number; angle: number; r: number }[];
}

export const HUB = "__hub";
const STEP = 92; // расстояние между соседними темами на дуге
const GAP = 170; // зазор между кластерами глав на луче

export function skillLayout(v: Vault, nodes: KNode[]): SkillLayout {
  const ids = new Set(nodes.map((n) => n.id));
  const out: SkillLayout = { pos: new Map([[HUB, { x: 0, y: 0 }]]), path: [], support: [], labels: [] };
  const subjects = v.subjects.filter((s) => nodes.some((n) => n.subjectId === s.id));
  const k = subjects.length;
  const half = k > 1 ? Math.PI / k : Math.PI / 2;
  const kids = (id: string) => nodes.filter((n) => n.parentId === id && !(n.support && n.supportFor && ids.has(n.supportFor)));
  const supports = (id: string) => nodes.filter((n) => n.support && n.supportFor === id);

  subjects.forEach((s, si) => {
    const theta = k > 1 ? (si / k) * Math.PI * 2 - Math.PI / 2 : -Math.PI / 2;
    const dir = { x: Math.cos(theta), y: Math.sin(theta) };
    const chapters = chaptersOf(v, s.id).filter((c) => ids.has(c.id));
    // Темы без главы собираем в «главу» из самих себя.
    const loose = nodes.filter((n) => n.subjectId === s.id && n.kind === "topic" && !(n.parentId && ids.has(n.parentId)));
    const groups: { head?: KNode; ring: KNode[] }[] = chapters.map((c) => ({ head: c, ring: kids(c.id) }));
    if (loose.length) groups.push({ ring: loose });

    let rho = 0;
    let prevTail = HUB;
    groups.forEach((g, gi) => {
      const n = g.ring.length;
      const arc = Math.PI * 0.86; // темы стоят на дуге от входа к выходу
      const r = Math.max(115, n > 1 ? ((n - 1) * STEP) / arc : 115);
      // Кластер должен влезать в сектор предмета.
      const minRho = (r + 110) / Math.sin(half * 0.9);
      rho = gi === 0 ? Math.max(k > 1 ? 1300 : 900, minRho) : Math.max(rho + GAP + r, minRho);
      const c = { x: dir.x * rho, y: dir.y * rho };
      if (gi === 0) { const m = rho - r - 50; out.labels.push({ subjectId: s.id, x: dir.x * m, y: dir.y * m, angle: theta, r: m - 160 }); }
      const head = g.head?.id;
      if (head) {
        out.pos.set(head, c);
        out.path.push({ from: prevTail, to: head });
      }
      // Дуга: вход смотрит к центру, выход — наружу; стороны чередуются, путь идёт змейкой.
      const side = gi % 2 === 0 ? 1 : -1;
      const entry = theta + Math.PI;
      let prev = head ?? prevTail;
      g.ring.forEach((t, i) => {
        const a = entry + side * (Math.PI - arc + (n > 1 ? (i / (n - 1)) * arc : arc));
        const p = { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
        out.pos.set(t.id, p);
        out.path.push({ from: prev, to: t.id });
        prev = t.id;
        // Ветки темы — отростком наружу от центра главы.
        placeBranches(t, a, p, 1);
        placeSupports(t, a, p, c);
      });
      prevTail = prev;
      rho += r;
    });

    // Вспомогательные темы — маленькими спутниками внутри дуги, ближе к центру главы.
    function placeSupports(main: KNode, _a: number, p: Pt, c: Pt) {
      const ss = supports(main.id);
      if (!ss.length) return;
      const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy) || 1;
      const ux = dx / d, uy = dy / d;
      const k = Math.min(78, d - 70);
      ss.forEach((sp, j) => {
        const off = (j - (ss.length - 1) / 2) * 96;
        const q = { x: p.x + ux * k - uy * off, y: p.y + uy * k + ux * off };
        out.pos.set(sp.id, q);
        out.support.push({ from: sp.id, to: main.id });
      });
    }

    function placeBranches(parent: KNode, a: number, p: Pt, depth: number) {
      const ks = kids(parent.id);
      ks.forEach((b, j) => {
        const spread = ks.length > 1 ? (j / (ks.length - 1) - 0.5) * 1.0 : 0;
        const ba = a + spread / depth;
        const q = { x: p.x + Math.cos(ba) * STEP * 0.95, y: p.y + Math.sin(ba) * STEP * 0.95 };
        out.pos.set(b.id, q);
        out.path.push({ from: parent.id, to: b.id });
        placeBranches(b, ba, q, depth + 1);
        placeSupports(b, ba, q, p);
      });
    }
  });
  return out;
}
