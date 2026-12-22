import cytoscape, { type Core, type StylesheetJson } from "cytoscape";
// @ts-expect-error — у плагина нет типов
import dagre from "cytoscape-dagre";
import type { NodeStatus, Vault } from "./types";
import { statusOf } from "./progress";
import { starLayout, type StarLayout } from "./starLayout";
import { Sky } from "./sky";
import { Camera } from "./camera";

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
  locked: "#4a5265",
  available: "#e9edf6",
  weak: "#e8857f",
  mastered: "#f0d899",
  rusty: "#c9925c",
};

const common: StylesheetJson = [
  { selector: "node:selected", style: { "border-width": 2, "border-color": "#dde3ee" } },
  { selector: "node, edge", style: { "transition-property": "opacity", "transition-duration": 250 } },
  { selector: "node.dim", style: { opacity: 0.18 } },
  { selector: "edge.dim", style: { opacity: 0.05 } },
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
      "underlay-opacity": 0.28,
      "underlay-shape": "ellipse",
      label: "data(title)",
      color: "#c3cada",
      "font-size": 11,
      "font-family": "Inter, system-ui, sans-serif",
      "text-valign": "bottom",
      "text-margin-y": 8,
      "text-wrap": "wrap",
      "text-max-width": "130px",
      "text-outline-color": "#0b0e14",
      "text-outline-width": 2,
      "text-outline-opacity": 0.8,
      "min-zoomed-font-size": 7,
    },
  },
  { selector: 'node[kind="chapter"]', style: { width: 30, height: 30, "underlay-padding": 18, "font-size": 14, "font-weight": 600, color: "#e9edf6" } },
  { selector: 'node[status="mastered"]', style: { "underlay-opacity": 0.42, "underlay-padding": 14 } },
  { selector: 'node[status="mastered"][kind="chapter"]', style: { "underlay-padding": 26 } },
  { selector: 'node[status="locked"]', style: { width: 11, height: 11, "underlay-opacity": 0.1, color: "#6c7486", "font-size": 10 } },
  { selector: 'node[status="locked"][kind="chapter"]', style: { width: 18, height: 18 } },
  { selector: 'node[status="weak"]', style: { "underlay-color": "#e8857f", "underlay-opacity": 0.4 } },
  { selector: "node.flash", style: { "underlay-color": "#e8857f", "underlay-opacity": 0.8, "underlay-padding": 28 } },
  { selector: "node.hover", style: { "underlay-opacity": 0.55, "underlay-padding": 16 } },
  // Линии созвездий: ствол-ветка — тонкие и тусклые, как на звёздном атласе.
  { selector: 'edge[type="tree"]', style: { width: 1.2, "line-color": "data(color)", opacity: 0.28, "curve-style": "straight" } },
  { selector: 'edge[type="tree"][lit]', style: { opacity: 0.65, width: 1.6 } },
  { selector: 'edge[type="prereq"]', style: { width: 1.5, "line-color": "#b8c4e6", opacity: 0.55, "curve-style": "straight", "target-arrow-shape": "triangle", "target-arrow-color": "#b8c4e6", "arrow-scale": 0.6 } },
  { selector: 'edge[type="link"]', style: { width: 1.2, "line-color": "#d9ad7c", "line-style": "dashed", "line-dash-pattern": [6, 7], opacity: 0.42, "curve-style": "unbundled-bezier", "control-point-distances": [120], "target-arrow-shape": "triangle", "target-arrow-color": "#d9ad7c", "arrow-scale": 0.6 } },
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
  camera!: Camera;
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
    this.camera = new Camera(this.cy, cyDiv);
    this.controls(container);
    this.tooltip(container);
    // Запоминаем масштаб и положение, чтобы при следующем запуске открыться там же.
    let saveT = 0;
    this.cy.on("viewport", () => {
      clearTimeout(saveT);
      saveT = window.setTimeout(() => {
        const p = this.cy.pan();
        localStorage.setItem(`wb.view.${this.mode}`, JSON.stringify({ z: this.cy.zoom(), x: p.x, y: p.y }));
      }, 400);
    });
    this.keys();
  }

  /** Плавный зум вокруг точки (по умолчанию — центр экрана). */
  zoomBy(k: number, at?: { x: number; y: number }) {
    this.camera.zoomBy(k, at);
  }

  private controls(container: HTMLElement) {
    const box = document.createElement("div");
    box.className = "zoom-ctl";
    box.innerHTML = `<button title="+" data-z="in">+</button><button title="−" data-z="out">−</button><button title="0" data-z="fit">⤢</button>`;
    box.addEventListener("click", (e) => {
      const z = (e.target as HTMLElement).dataset.z;
      if (z === "in") this.zoomBy(1.8);
      if (z === "out") this.zoomBy(1 / 1.8);
      if (z === "fit") this.fit(true);
    });
    container.appendChild(box);
  }

  /** Клавиатура: держи стрелки/WASD — карта едет с разгоном (Shift — быстрее), +/− — зум, 0/Home — вписать. */
  private keys() {
    const dir: Record<string, "left" | "right" | "up" | "down"> = {
      arrowleft: "left", a: "left", arrowright: "right", d: "right", arrowup: "up", w: "up", arrowdown: "down", s: "down",
      ф: "left", в: "right", ц: "up", ы: "down", // та же раскладка WASD на русской клавиатуре
    };
    const blocked = (e: KeyboardEvent) =>
      (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]") || document.querySelector(".modal") || !this.cy.container()?.offsetParent;
    window.addEventListener("keydown", (e) => {
      if (blocked(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (dir[k]) this.camera.key(dir[k], true, e.shiftKey);
      else if (k === "+" || k === "=") this.zoomBy(1.6);
      else if (k === "-" || k === "_") this.zoomBy(1 / 1.6);
      else if (k === "0" || k === "home") this.fit(true);
      else return;
      e.preventDefault();
    });
    window.addEventListener("keyup", (e) => {
      const k = e.key.toLowerCase();
      if (dir[k]) this.camera.key(dir[k], false, e.shiftKey);
    });
    window.addEventListener("blur", () => this.camera.stop());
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
          id: n.id, title: n.title, summary: n.summary, label: TREE_ICON[st] + n.title, kind: n.kind, status: st,
          fill: TREE_FILL[st], color,
          core: st === "available" ? mix(color, "#ffffff", 0.6) : STAR_CORE[st],
          glow: st === "mastered" ? "#e3c47a" : st === "rusty" ? "#c07a3a" : color,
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
      this.camera.syncZoom();
    } else this.fit();
    if (selected) this.cy.$id(selected).select();
    this.sky.draw();
  }

  /** Вернуть вид с прошлого запуска (если карта не пустая). */
  restoreView() {
    try {
      const v = JSON.parse(localStorage.getItem(`wb.view.${this.mode}`) ?? "null");
      if (v && this.cy.nodes().length) {
        this.cy.viewport({ zoom: v.z, pan: { x: v.x, y: v.y } });
        this.camera.syncZoom();
      }
    } catch {
      /* старый формат — просто вписываем */
    }
  }

  /** Подсказка при наведении на звезду: название, статус, коротко о теме. */
  private tooltip(container: HTMLElement) {
    const tip = document.createElement("div");
    tip.className = "tip";
    container.appendChild(tip);
    let timer = 0;
    this.cy.on("mouseover", "node", (e) => {
      const n = e.target;
      n.addClass("hover");
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const d = n.data();
        const st = d.status as NodeStatus;
        tip.innerHTML = `<b>${escHtml(d.title)}</b><span class="s st-${st}">${STATUS_LABEL[st]}</span>${d.summary ? `<p>${escHtml(d.summary)}</p>` : ""}`;
        const p = n.renderedPosition();
        const w = container.clientWidth;
        tip.style.left = Math.min(p.x + 16, w - 270) + "px";
        tip.style.top = p.y + 14 + "px";
        tip.classList.add("on");
      }, 280);
    });
    this.cy.on("mouseout", "node", (e) => {
      e.target.removeClass("hover");
      clearTimeout(timer);
      tip.classList.remove("on");
    });
    this.cy.on("viewport tapstart", () => {
      clearTimeout(timer);
      tip.classList.remove("on");
    });
  }

  fit(animate = false) {
    if (!this.cy.nodes().length) return;
    if (!animate) {
      this.cy.fit(undefined, 60);
      return this.camera.syncZoom();
    }
    this.camera.stop();
    this.cy.stop();
    this.cy.animate({ fit: { eles: this.cy.elements(), padding: 60 } }, { duration: 550, easing: "ease-in-out-cubic", complete: () => this.camera.syncZoom() });
  }

  focus(id: string) {
    const n = this.cy.$id(id);
    if (!n.length) return;
    this.cy.$(":selected").unselect();
    n.select();
    this.camera.stop();
    this.cy.stop();
    this.cy.animate({ center: { eles: n }, zoom: Math.max(this.cy.zoom(), 1) }, { duration: 600, easing: "ease-in-out-cubic", complete: () => this.camera.syncZoom() });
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

const STATUS_LABEL: Record<NodeStatus, string> = {
  locked: "🔒 заперто — сначала пререквизиты",
  available: "◯ доступно — можно проходить",
  weak: "⚠ просело — стоит подтянуть",
  mastered: "★ закрыто",
  rusty: "⟳ пора повторить",
};

const escHtml = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
