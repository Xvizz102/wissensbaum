import type { Core } from "cytoscape";

// Фон звёздной карты: россыпь звёзд с параллаксом и мерцанием
// плюс туманность-подложка под каждым созвездием (предметом).

interface Dot { x: number; y: number; r: number; a: number; tw: number; ph: number }
export interface Nebula { x: number; y: number; r: number; color: string; title: string; angle?: number }

const TILE = 1600;

export class Sky {
  enabled = true;
  private ctx: CanvasRenderingContext2D;
  private dots: Dot[] = [];
  private nebulae: Nebula[] = [];
  private t = 0;

  constructor(private canvas: HTMLCanvasElement, private cy: Core) {
    this.ctx = canvas.getContext("2d")!;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 340; i++)
      this.dots.push({ x: rnd() * TILE, y: rnd() * TILE, r: rnd() < 0.08 ? 1.6 : 0.4 + rnd() * 0.9, a: 0.15 + rnd() * 0.45, tw: 0.3 + rnd() * 1.0, ph: rnd() * 6.28 });
    new ResizeObserver(() => this.request()).observe(canvas.parentElement!);
    // При перемещении карты перерисовываем не чаще кадра, а не на каждое событие мыши.
    cy.on("viewport", () => this.request());
    // Мерцание — ~15 кадров/с и только когда окно видно.
    setInterval(() => {
      if (document.hidden || !this.enabled) return;
      this.t += 0.066;
      this.request();
    }, 66);
  }

  private queued = false;
  request() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  setNebulae(n: Nebula[]) {
    this.nebulae = n;
  }

  draw() {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = c.parentElement!.clientWidth;
    const h = c.parentElement!.clientHeight;
    if (c.width !== w * dpr || c.height !== h * dpr) {
      c.width = w * dpr;
      c.height = h * dpr;
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.enabled) return;

    const bg = g.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.8);
    bg.addColorStop(0, "#121826");
    bg.addColorStop(1, "#0a0d13");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    // Звёзды фона двигаются медленнее карты — эффект глубины.
    const pan = this.cy.pan();
    const ox = ((pan.x * 0.12) % TILE + TILE) % TILE;
    const oy = ((pan.y * 0.12) % TILE + TILE) % TILE;
    for (const d of this.dots) {
      const a = d.a * (0.65 + 0.35 * Math.sin(this.t * d.tw + d.ph));
      g.fillStyle = `rgba(220,228,255,${a})`;
      for (let x = d.x + ox - TILE; x < w; x += TILE)
        for (let y = d.y + oy - TILE; y < h; y += TILE) {
          if (x < -2 || y < -2) continue;
          g.beginPath();
          g.arc(x, y, d.r, 0, Math.PI * 2);
          g.fill();
        }
    }

    // Подписи предметов — вдоль луча от центра, как надписи на дереве прокачки.
    const z = this.cy.zoom();
    for (const n of this.nebulae) {
      const x = n.x * z + pan.x;
      const y = n.y * z + pan.y;
      const len = n.r * z;
      let a = n.angle ?? 0;
      const flip = Math.cos(a) < 0;
      if (flip) a += Math.PI; // текст не вверх ногами
      let size = Math.min(30, Math.max(10, 24 * z));
      g.font = `700 ${size}px Inter, system-ui, sans-serif`;
      const tw = g.measureText(n.title.toUpperCase()).width;
      if (tw > len * 0.9) size = Math.max(7, (size * len * 0.9) / tw);
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.font = `700 ${size}px Inter, system-ui, sans-serif`;
      // Подпись прижата к первой главе и тянется к центру.
      g.textAlign = flip ? "left" : "right";
      g.textBaseline = "middle";
      g.fillStyle = hexA(n.color, 0.85);
      g.fillText(n.title.toUpperCase(), 0, 0);
      g.restore();
    }

    // «Учить дальше» пульсирует золотым ореолом — сразу видно, куда идти.
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.2);
    this.cy.nodes(".next").forEach((node) => {
      const p = node.renderedPosition();
      if (p.x < -80 || p.y < -80 || p.x > w + 80 || p.y > h + 80) return;
      const rr = Math.max(9, (node.data("kind") === "chapter" ? 60 : 36) * z) * (1 + 0.4 * pulse);
      const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
      gr.addColorStop(0, `rgba(227,196,122,${0.45 * (0.5 + 0.5 * pulse)})`);
      gr.addColorStop(1, "rgba(227,196,122,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(p.x, p.y, rr, 0, Math.PI * 2);
      g.fill();
    });
  }
}

function hexA(hex: string, a: number) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${a})`;
}
