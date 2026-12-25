import { t } from "./i18n";
import cytoscape, { type Core, type StylesheetJson } from "cytoscape";
// @ts-expect-error — у плагина нет типов
import dagre from "cytoscape-dagre";
import type { NodeStatus, Vault } from "./types";
import { statusOf } from "./progress";
import { skillLayout, HUB } from "./skillLayout";
import { nextSteps } from "./path";
import { examGate, examStatus } from "./exam";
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
const SKILL_FILL = (st: NodeStatus, c: string) =>
  st === "mastered" ? "#d9b866" : st === "rusty" ? "#a8743f" : st === "weak" ? "#5a2a2e" : st === "locked" ? "#151a22" : mix(c, "#141922", 0.65);
const SKILL_RING = (st: NodeStatus, c: string) =>
  st === "mastered" ? "#f0d899" : st === "rusty" ? "#c9925c" : st === "weak" ? "#e8857f" : st === "locked" ? "#566076" : c;

const common: StylesheetJson = [
  { selector: "node:selected", style: { "border-width": 2, "border-color": "#dde3ee" } },
  { selector: "node, edge", style: { "transition-property": "opacity", "transition-duration": 250 } },
  { selector: "node.dim", style: { opacity: 0.18 } },
  { selector: "edge.dim", style: { opacity: 0.05 } },
];

// «Дерево прокачки»: узлы в круглых оправах, путь — линии между ними.
// Закрытый путь горит золотом, путь к доступной теме — светлый, остальное тусклое.
const STARS: StylesheetJson = [
  {
    selector: "node",
    style: {
      shape: "ellipse",
      width: 22,
      height: 22,
      "background-color": "data(fill)",
      "border-width": 2.5,
      "border-color": "data(ring)",
      "underlay-color": "data(glow)",
      "underlay-padding": 6,
      "underlay-opacity": 0,
      "underlay-shape": "ellipse",
      label: "data(title)",
      color: "#c3cada",
      "font-size": 10.5,
      "font-family": "Inter, system-ui, sans-serif",
      "text-valign": "bottom",
      "text-margin-y": 6,
      "text-wrap": "wrap",
      "text-max-width": "110px",
      "text-outline-color": "#0b0e14",
      "text-outline-width": 2.5,
      "text-outline-opacity": 0.9,
      "min-zoomed-font-size": 9,
    },
  },
  { selector: 'node[kind="chapter"]', style: { width: 46, height: 46, "border-width": 4, "font-size": 13, "font-weight": 600, color: "#e9edf6", "text-max-width": "160px", "text-margin-y": 8, "min-zoomed-font-size": 9 } },
  { selector: 'node[kind="hub"]', style: { width: 240, height: 240, "border-width": 10, "border-color": "#6b5a33", "background-color": "#141922", label: "data(title)", "text-valign": "center", "text-margin-y": 0, "font-size": 72, "font-weight": 800, color: "#8a7a55", "min-zoomed-font-size": 2, "underlay-opacity": 0.12, "underlay-padding": 50, "underlay-color": "#e3c47a" } },
  { selector: 'node[kind="hub"][exam="available"]', style: { "border-color": "#e3c47a", color: "#f3e2b0", "underlay-opacity": 0.4 } },
  { selector: 'node[kind="hub"][exam="mastered"]', style: { "border-color": "#f0d899", "background-color": "#d9b866", color: "#1b1606", "underlay-opacity": 0.55, "underlay-padding": 40 } },
  { selector: 'node[status="mastered"], node[status="rusty"]', style: { "underlay-opacity": 0.35, "underlay-padding": 7 } },
  { selector: 'node[status="mastered"][kind="chapter"]', style: { "underlay-padding": 14, "underlay-opacity": 0.45 } },
  { selector: 'node[status="locked"]', style: { color: "#8d96a9", "border-style": "solid" } },
  // Следующая тема предмета: светлое кольцо в цвете предмета. Золотая залитая звезда значит «закрыто», поэтому путать их нельзя.
  { selector: "node.next", style: { "border-width": 4, color: "#e9edf6", "font-weight": 700, "z-index": 20 } },
  // Одна главная тема — та же, что на кнопке «Учить дальше».
  { selector: "node.main", style: { width: 34, height: 34, "border-width": 5, "border-color": "#ffffff", "underlay-color": "#e3c47a", "underlay-opacity": 0.35, "underlay-padding": 12, color: "#f3e2b0", "font-size": 13, "min-zoomed-font-size": 9, "z-index": 30 } },
  { selector: "node.flash", style: { "underlay-color": "#e8857f", "underlay-opacity": 0.8, "underlay-padding": 20 } },
  { selector: "node.hover", style: { "underlay-opacity": 0.5, "underlay-padding": 12, "underlay-color": "data(ring)" } },
  { selector: "node[support]", style: { width: 13, height: 13, "border-width": 2, "font-size": 9, color: "#9aa3b5", "text-max-width": "90px", "border-style": "dashed", "min-zoomed-font-size": 11 } },
  // На общем виде вспомогательные темы скрыты: там важны только главы и путь.
  { selector: "node[support].far", style: { display: "none" } },
  { selector: 'edge[type="support"]', style: { width: 1.5, "line-color": "#6c7486", "line-style": "dashed", "line-dash-pattern": [3, 4], "curve-style": "straight", opacity: 0.8 } },
  { selector: 'edge[type="path"]', style: { width: 3, "line-color": "#3b4558", "curve-style": "straight", "z-index": 1 } },
  { selector: 'edge[type="path"][state="open"]', style: { "line-color": "data(color)", opacity: 0.85, width: 3.5 } },
  { selector: 'edge[type="path"][state="lit"]', style: { "line-color": "#d9b866", width: 4.5, "z-index": 2 } },
  { selector: 'edge[type="path"][hub]', style: { width: 2.5, "line-style": "dashed", "line-dash-pattern": [2, 8] } },
  // Связи пререквизитов и межпредметные — только при наведении/выборе, иначе каша.
  { selector: 'edge[type="prereq"]', style: { width: 1.6, "line-color": "#b8c4e6", opacity: 0, "curve-style": "unbundled-bezier", "control-point-distances": [60], "target-arrow-shape": "triangle", "target-arrow-color": "#b8c4e6", "arrow-scale": 0.7, events: "no" } },
  { selector: 'edge[type="link"]', style: { width: 1.4, "line-color": "#d9ad7c", "line-style": "dashed", "line-dash-pattern": [6, 7], opacity: 0, "curve-style": "unbundled-bezier", "control-point-distances": [140], "target-arrow-shape": "triangle", "target-arrow-color": "#d9ad7c", "arrow-scale": 0.7, events: "no" } },
  { selector: 'edge[type="prereq"].show, edge[type="link"].show', style: { opacity: 0.8 } },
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
  /** Тема с кнопки «Учить дальше»: одна пульсирует на карте. */
  mainNext: string | null = null;
  onSelect: (id: string | null) => void = () => {};
  /** Клик по узлу открывает урок / главу на весь экран. */
  onOpen: (id: string) => void = () => {};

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
    this.cy.on("tap", "node", (e) => e.target.id() !== HUB && this.onSelect(e.target.id()));
    this.cy.on("tap", "node", (e) => this.onOpen(e.target.id()));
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
    this.cy.on("zoom", () => this.lod());
    // Окно или панель изменили размер, а карта была вписана целиком — вписываем снова.
    this.cy.on("resize", () => this.isFitted() && this.fit());
    this.keys();
    this.hoverLinks();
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
      (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]") || document.querySelector(".modal, .lesson") || !this.cy.container()?.offsetParent;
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

    const stars = this.mode === "stars";
    const lay = stars ? skillLayout(v, nodes) : null;
    const next = new Set(nextSteps(v).map((n) => n.id));
    for (const n of nodes) {
      const st = statuses.get(n.id)!;
      const color = subj(n.subjectId)?.color ?? "#888";
      els.push({
        group: "nodes",
        classes: n.id === this.mainNext ? "next main" : next.has(n.id) ? "next" : "",
        data: {
          id: n.id, title: n.title, summary: n.summary, ...(n.support ? { support: 1 } : {}), label: TREE_ICON[st] + n.title, kind: n.kind, status: st,
          fill: stars ? SKILL_FILL(st, color) : TREE_FILL[st], color,
          ring: stars ? SKILL_RING(st, color) : color,
          glow: st === "mastered" ? "#e3c47a" : st === "rusty" ? "#c07a3a" : st === "weak" ? "#e8857f" : color,
        },
      });
    }
    if (lay && nodes.length) {
      const es = examStatus(v);
      const g = examGate(v);
      els.push({ group: "nodes", data: {
        id: HUB, kind: "hub", title: t("hub_short"), status: es === "none" ? "locked" : es, exam: es,
        summary: es === "none" ? t("hub_none") : es === "mastered" ? t("hub_done") : t("hub_gate", { d: g.done, t: g.total }),
      } });
      for (const e of lay.path) {
        const a = e.from === HUB ? "mastered" : statuses.get(e.from);
        const b = statuses.get(e.to);
        const done = (x?: string) => x === "mastered" || x === "rusty";
        const state = done(a) && done(b) ? "lit" : done(a) && b !== "locked" ? "open" : e.from === HUB && b !== "locked" ? "open" : "dim";
        const color = subj(v.nodes.find((n) => n.id === e.to)?.subjectId ?? "")?.color ?? "#888";
        els.push({ group: "edges", data: { id: `p:${e.from}>${e.to}`, source: e.from, target: e.to, type: "path", state, color, ...(e.from === HUB ? { hub: 1 } : {}) } });
      }
      for (const e of lay.support)
        els.push({ group: "edges", data: { id: `s:${e.from}>${e.to}`, source: e.from, target: e.to, type: "support" } });
    } else {
      for (const n of nodes)
        if (n.parentId && ids.has(n.parentId))
          els.push({ group: "edges", data: { id: `tree:${n.id}`, source: n.parentId, target: n.id, type: "tree" } });
    }
    for (const e of v.edges)
      if (ids.has(e.from) && ids.has(e.to)) els.push({ group: "edges", data: { id: e.id, source: e.from, target: e.to, type: e.type } });

    const keepView = this.cy.nodes().length > 0 && this.cy.nodes().length === els.filter((e) => e.group === "nodes").length;
    const pan = this.cy.pan();
    const zoom = this.cy.zoom();
    this.cy.elements().remove();
    this.cy.add(els);

    if (lay) {
      this.cy.nodes().positions((n) => lay.pos.get(n.id()) ?? { x: 0, y: 0 });
      this.sky.setNebulae(lay.labels.map((l) => ({ x: l.x, y: l.y, r: l.r, angle: l.angle, color: subj(l.subjectId)?.color ?? "#888", title: subj(l.subjectId)?.title ?? "" })));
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
    this.level = "";
    this.lod();
    if (selected) this.cy.$id(selected).select();
    this.sky.draw();
  }

  /**
   * Подробность по масштабу: издалека названия глав остаются читаемыми (шрифт растёт
   * навстречу зуму), а вспомогательные темы прячутся.
   */
  private level = "";
  private lod() {
    if (this.mode !== "stars") return;
    const z = this.cy.zoom();
    const size = Math.round(Math.min(60, Math.max(13, 12 / z)));
    const far = z < 0.35;
    const key = `${size}|${far}`;
    if (key === this.level) return;
    this.level = key;
    this.cy.batch(() => {
      this.cy.nodes('[kind="chapter"]').style({ "font-size": size, "text-max-width": `${size * 12}px` });
      this.cy.nodes("[support]").toggleClass("far", far);
    });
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
        tip.innerHTML = d.kind === "hub"
          ? `<b>${escHtml(t("ex_hub_tip"))}</b><p>${escHtml(d.summary)}</p>`
          : `<b>${escHtml(d.title)}</b>${d.support ? `<span class="s">${escHtml(t("support_tag"))} · </span>` : ""}<span class="s st-${st}">${t("sl_" + st)}</span>${d.summary ? `<p>${escHtml(d.summary)}</p>` : ""}`;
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

  private fitted = "";
  private viewKey() {
    const p = this.cy.pan();
    return [this.cy.zoom() * 1000, p.x, p.y].map(Math.round).join();
  }
  private isFitted() {
    return this.fitted !== "" && this.fitted === this.viewKey();
  }

  fit(animate = false) {
    if (!this.cy.nodes().length) return;
    if (!animate) {
      this.cy.fit(undefined, 60);
      this.fitted = this.viewKey();
      return this.camera.syncZoom();
    }
    this.camera.stop();
    this.cy.stop();
    this.cy.animate({ fit: { eles: this.cy.elements(), padding: 60 } }, { duration: 550, easing: "ease-in-out-cubic", complete: () => { this.camera.syncZoom(); this.fitted = this.viewKey(); } });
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
    this.cy.elements().removeClass("dim show");
    if (!id) return;
    const n = this.cy.$id(id);
    if (!n.length) return;
    n.connectedEdges('[type="prereq"], [type="link"]').addClass("show");
    if (this.mode === "tree") this.cy.elements().not(n.closedNeighborhood()).addClass("dim");
  }

  /** Связи узла видны при наведении. */
  private hoverLinks() {
    this.cy.on("mouseover", "node", (e) => e.target.connectedEdges('[type="prereq"], [type="link"]').addClass("show"));
    this.cy.on("mouseout", "node", (e) => {
      const sel = this.cy.$(":selected");
      e.target.connectedEdges('[type="prereq"], [type="link"]').not(sel.connectedEdges()).removeClass("show");
    });
  }
}

function mix(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("");
}


const escHtml = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
