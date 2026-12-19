import cytoscape, { type Core, type StylesheetJson } from "cytoscape";
// @ts-expect-error — у плагина нет типов
import dagre from "cytoscape-dagre";
import type { NodeStatus, Vault } from "./types";
import { statusOf } from "./progress";
import { starLayout, type StarLayout } from "./starLayout";
import { Sky } from "./sky";

cytoscape.use(dagre);

export type MapMode = "stars" | "tree";

const TREE_FILL: Record<NodeStatus, string> = {
  locked: "#23262f",
  available: "#2b3350",
  weak: "#5a1f2b",
  mastered: "#c9a227",
  rusty: "#8a5a2b",
};
const TREE_ICON: Record<NodeStatus, string> = { locked: "🔒 ", available: "", weak: "⚠ ", mastered: "★ ", rusty: "⟳ " };

/** Цвет ядра звезды: закрытые горят золотом, запертые еле видны. */
const STAR_CORE: Record<NodeStatus, string> = {
  locked: "#5a6178",
  available: "#eef1ff",
  weak: "#ff5c7a",
  mastered: "#ffe28a",
  rusty: "#d08a4a",
};

const common: StylesheetJson = [
  { selector: "node:selected", style: { "border-width": 3, "border-color": "#ffffff" } },
  { selector: "node.dim", style: { opacity: 0.15 } },
  { selector: "edge.dim", style: { opacity: 0.04 } },
];

const STARS: StylesheetJson = [
  {
    selector: "node",
    style: {
      shape: "ellipse",
      width: 16,
      height: 16,
      "background-color": "data(core)",
      "border-width": 0,
      "underlay-color": "data(glow)",
      "underlay-padding": 9,
      "underlay-opacity": 0.35,
      "underlay-shape": "ellipse",
      label: "data(title)",
      color: "#cfd5ea",
      "font-size": 11,
      "font-family": "Inter, system-ui, sans-serif",
      "text-valign": "bottom",
      "text-margin-y": 8,
      "text-wrap": "wrap",
      "text-max-width": "130px",
      "text-outline-color": "#07080d",
      "text-outline-width": 2,
      "text-outline-opacity": 0.8,
      "min-zoomed-font-size": 7,
    },
  },
  { selector: 'node[kind="chapter"]', style: { width: 30, height: 30, "underlay-padding": 18, "font-size": 14, "font-weight": "bold", color: "#ffffff" } },
  { selector: 'node[status="mastered"]', style: { "underlay-opacity": 0.55, "underlay-padding": 14 } },
  { selector: 'node[status="mastered"][kind="chapter"]', style: { "underlay-padding": 26 } },
  { selector: 'node[status="locked"]', style: { width: 11, height: 11, "underlay-opacity": 0.12, color: "#7a8098", "font-size": 10 } },
  { selector: 'node[status="locked"][kind="chapter"]', style: { width: 18, height: 18 } },
  { selector: 'node[status="weak"]', style: { "underlay-color": "#ff5c7a", "underlay-opacity": 0.5 } },
  { selector: "node.flash", style: { "underlay-color": "#ff5c7a", "underlay-opacity": 0.9, "underlay-padding": 30 } },
  // Линии созвездий: ствол-ветка — тонкие и тусклые, как на звёздном атласе.
  { selector: 'edge[type="tree"]', style: { width: 1.2, "line-color": "data(color)", opacity: 0.35, "curve-style": "straight" } },
  { selector: 'edge[type="tree"][lit]', style: { opacity: 0.8, width: 1.6 } },
  { selector: 'edge[type="prereq"]', style: { width: 1.5, "line-color": "#c9d1ff", opacity: 0.7, "curve-style": "straight", "target-arrow-shape": "triangle", "target-arrow-color": "#c9d1ff", "arrow-scale": 0.6 } },
  { selector: 'edge[type="link"]', style: { width: 1.2, "line-color": "#ffb86b", "line-style": "dashed", "line-dash-pattern": [6, 6], opacity: 0.55, "curve-style": "unbundled-bezier", "control-point-distances": [120], "target-arrow-shape": "triangle", "target-arrow-color": "#ffb86b", "arrow-scale": 0.6 } },
  ...common,
];

const TREE: StylesheetJson = [
  {
    selector: "node",
    style: {
      label: "data(label)", "text-wrap": "wrap", "text-max-width": "150px", "text-valign": "center", "text-halign": "center",
      color: "#e8eaf2", "font-size": 12, "font-family": "Inter, system-ui, sans-serif", width: 170, height: 54, shape: "round-rectangle",
      "background-color": "data(fill)", "border-width": 2, "border-color": "data(color)",
    },
  },
  { selector: 'node[kind="chapter"]', style: { width: 200, height: 64, "font-size": 14, "font-weight": "bold", "border-width": 4, shape: "cut-rectangle" } },
  { selector: 'node[status="locked"]', style: { color: "#7d8291", "border-style": "dashed" } },
  { selector: 'node[status="mastered"]', style: { color: "#1b1606" } },
  { selector: 'node[status="weak"]', style: { "border-color": "#ff5c7a", "border-width": 4 } },
  { selector: "node.flash", style: { "border-color": "#ff5c7a", "border-width": 7 } },
  { selector: "edge", style: { width: 2, "curve-style": "bezier", "target-arrow-shape": "triangle", "arrow-scale": 0.9 } },
  { selector: 'edge[type="tree"]', style: { "line-color": "#4a4f61", "target-arrow-shape": "none", "curve-style": "taxi", "taxi-direction": "rightward" } },
  { selector: 'edge[type="prereq"]', style: { "line-color": "#9aa7ff", "target-arrow-color": "#9aa7ff", width: 2.5 } },
  { selector: 'edge[type="link"]', style: { "line-color": "#ffb86b", "target-arrow-color": "#ffb86b", "line-style": "dashed", width: 1.5, "curve-style": "unbundled-bezier", "control-point-distances": [60] } },
  ...common,
];

export class MapView {
  cy: Core;
  sky: Sky;
  mode: MapMode;
  onSelect: (id: string | null) => void = () => {};
  private layout: StarLayout | null = null;

  constructor(container: HTMLElement, mode: MapMode = "stars") {
    this.mode = mode;
    container.style.position = "relative";
    const skyCanvas = document.createElement("canvas");
    skyCanvas.className = "sky";
    const cyDiv = document.createElement("div");
    cyDiv.className = "cy";
    container.append(skyCanvas, cyDiv);

    this.cy = cytoscape({
      container: cyDiv,
      wheelSensitivity: 0.6,
      minZoom: 0.08,
      maxZoom: 3,
      boxSelectionEnabled: false,
      selectionType: "single",
      style: mode === "stars" ? STARS : TREE,
    });
    this.sky = new Sky(skyCanvas, this.cy);
    this.sky.enabled = mode === "stars";
    this.cy.autoungrabify(true); // звёзды не растаскиваются случайно при перемещении карты
    this.cy.on("tap", "node", (e) => this.onSelect(e.target.id()));
    this.cy.on("tap", (e) => e.target === this.cy && this.onSelect(null));
    this.cy.on("dbltap", (e) => {
      if (e.target === this.cy) this.zoomBy(1.6, e.renderedPosition);
      else this.focus(e.target.id());
    });
    this.controls(container);
    this.keys();
  }

  /** Плавный зум вокруг точки (по умолчанию — центр экрана). */
  zoomBy(k: number, at?: { x: number; y: number }) {
    const cy = this.cy;
    const p = at ?? { x: cy.width() / 2, y: cy.height() / 2 };
    const z = Math.min(cy.maxZoom(), Math.max(cy.minZoom(), cy.zoom() * k));
    cy.stop();
    cy.animate({ zoom: { level: z, renderedPosition: p } }, { duration: 180, easing: "ease-out" });
  }

  panBy(dx: number, dy: number) {
    this.cy.stop();
    this.cy.animate({ panBy: { x: dx, y: dy } }, { duration: 140, easing: "ease-out" });
  }

  private controls(container: HTMLElement) {
    const box = document.createElement("div");
    box.className = "zoom-ctl";
    box.innerHTML = `<button title="+" data-z="in">+</button><button title="−" data-z="out">−</button><button title="0" data-z="fit">⤢</button>`;
    box.addEventListener("click", (e) => {
      const z = (e.target as HTMLElement).dataset.z;
      if (z === "in") this.zoomBy(1.4);
      if (z === "out") this.zoomBy(1 / 1.4);
      if (z === "fit") this.fit(true);
    });
    container.appendChild(box);
  }

  /** Клавиатура: стрелки/WASD — сдвиг, +/− — зум, 0/Home — вписать. Не мешает вводу текста. */
  private keys() {
    window.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") || document.querySelector(".modal")) return;
      if (!this.cy.container()?.offsetParent) return; // карта скрыта
      const step = e.shiftKey ? 300 : 120;
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") this.panBy(step, 0);
      else if (k === "arrowright" || k === "d") this.panBy(-step, 0);
      else if (k === "arrowup" || k === "w") this.panBy(0, step);
      else if (k === "arrowdown" || k === "s") this.panBy(0, -step);
      else if (k === "+" || k === "=") this.zoomBy(1.3);
      else if (k === "-" || k === "_") this.zoomBy(1 / 1.3);
      else if (k === "0" || k === "home") this.fit(true);
      else return;
      e.preventDefault();
    });
  }

  setMode(m: MapMode) {
    this.mode = m;
    this.cy.style(m === "stars" ? STARS : TREE);
    this.sky.enabled = m === "stars";
    this.cy.elements().remove(); // следующий render заново разложит и впишет
  }

  render(v: Vault, subjectFilter: string | null, selected: string | null) {
    const now = Date.now();
    const subj = (sid: string) => v.subjects.find((s) => s.id === sid);
    const nodes = v.nodes.filter((n) => !subjectFilter || n.subjectId === subjectFilter);
    const ids = new Set(nodes.map((n) => n.id));
    const statuses = new Map(nodes.map((n) => [n.id, statusOf(v, n, now)]));
    const els: cytoscape.ElementDefinition[] = [];

    for (const n of nodes) {
      const st = statuses.get(n.id)!;
      const color = subj(n.subjectId)?.color ?? "#888";
      els.push({
        group: "nodes",
        data: {
          id: n.id, title: n.title, label: TREE_ICON[st] + n.title, kind: n.kind, status: st,
          fill: TREE_FILL[st], color,
          core: st === "available" ? mix(color, "#ffffff", 0.55) : STAR_CORE[st],
          glow: st === "mastered" ? "#ffd34d" : st === "rusty" ? "#c07a3a" : color,
        },
      });
    }
    for (const n of nodes)
      if (n.parentId && ids.has(n.parentId)) {
        const lit = statuses.get(n.parentId) === "mastered" && statuses.get(n.id) === "mastered";
        els.push({ group: "edges", data: { id: `tree:${n.id}`, source: n.parentId, target: n.id, type: "tree", color: subj(n.subjectId)?.color ?? "#888", ...(lit ? { lit: 1 } : {}) } });
      }
    for (const e of v.edges)
      if (ids.has(e.from) && ids.has(e.to)) els.push({ group: "edges", data: { id: e.id, source: e.from, target: e.to, type: e.type } });

    const keepView = this.cy.nodes().length > 0 && this.cy.nodes().length === nodes.length;
    const pan = this.cy.pan();
    const zoom = this.cy.zoom();
    this.cy.elements().remove();
    this.cy.add(els);

    if (this.mode === "stars") {
      this.layout = starLayout(nodes, v.subjects);
      this.cy.nodes().positions((n) => this.layout!.pos.get(n.id()) ?? { x: 0, y: 0 });
      this.sky.setNebulae(
        [...this.layout.centers].map(([id, c]) => ({ ...c, color: subj(id)?.color ?? "#888", title: subj(id)?.title ?? id })),
      );
    } else {
      this.sky.setNebulae([]);
      this.cy.elements().not('edge[type="link"]')
        .layout({ name: "dagre", rankDir: "LR", nodeSep: 28, rankSep: 70, animate: false } as cytoscape.LayoutOptions).run();
    }
    if (keepView) {
      this.cy.pan(pan);
      this.cy.zoom(zoom);
    } else this.fit();
    if (selected) this.cy.$id(selected).select();
    this.sky.draw();
  }

  fit(animate = false) {
    if (!this.cy.nodes().length) return;
    if (!animate) return void this.cy.fit(undefined, 60);
    this.cy.stop();
    this.cy.animate({ fit: { eles: this.cy.elements(), padding: 60 } }, { duration: 300, easing: "ease-in-out" });
  }

  focus(id: string) {
    const n = this.cy.$id(id);
    if (!n.length) return;
    this.cy.$(":selected").unselect();
    n.select();
    this.cy.stop();
    this.cy.animate({ center: { eles: n }, zoom: Math.max(this.cy.zoom(), 1) }, { duration: 400, easing: "ease-in-out" });
  }

  /** Подсветка просевших узлов после проваленного теста. */
  flash(ids: string[]) {
    let sel = this.cy.collection();
    for (const id of ids) sel = sel.union(this.cy.$id(id));
    sel.addClass("flash");
    setTimeout(() => sel.removeClass("flash"), 4000);
  }

  highlightNeighborhood(id: string | null) {
    this.cy.elements().removeClass("dim");
    if (!id) return;
    const n = this.cy.$id(id);
    if (!n.length) return;
    this.cy.elements().not(n.closedNeighborhood()).addClass("dim");
  }
}

function mix(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("");
}
