import cytoscape, { type Core } from "cytoscape";
// @ts-expect-error — у плагина нет типов
import dagre from "cytoscape-dagre";
import type { NodeStatus, Vault } from "./types";
import { statusOf } from "./progress";

cytoscape.use(dagre);

const STATUS_FILL: Record<NodeStatus, string> = {
  locked: "#23262f",
  available: "#2b3350",
  weak: "#5a1f2b",
  mastered: "#c9a227",
  rusty: "#8a5a2b",
};
const STATUS_ICON: Record<NodeStatus, string> = {
  locked: "🔒 ",
  available: "",
  weak: "⚠ ",
  mastered: "★ ",
  rusty: "⟳ ",
};

export class MapView {
  cy: Core;
  onSelect: (id: string | null) => void = () => {};

  constructor(container: HTMLElement) {
    this.cy = cytoscape({
      container,
      wheelSensitivity: 0.25,
      minZoom: 0.15,
      maxZoom: 2.5,
      style: [
        {
          selector: "node",
          style: {
            label: "data(label)",
            "text-wrap": "wrap",
            "text-max-width": "150px",
            "text-valign": "center",
            "text-halign": "center",
            color: "#e8eaf2",
            "font-size": 12,
            "font-family": "Inter, system-ui, sans-serif",
            width: 170,
            height: 54,
            shape: "round-rectangle",
            "background-color": "data(fill)",
            "border-width": 2,
            "border-color": "data(color)",
          },
        },
        { selector: 'node[kind="chapter"]', style: { width: 200, height: 64, "font-size": 14, "font-weight": "bold", "border-width": 4, shape: "cut-rectangle" } },
        { selector: 'node[status="locked"]', style: { color: "#7d8291", "border-style": "dashed" } },
        { selector: 'node[status="mastered"]', style: { color: "#1b1606" } },
        { selector: 'node[status="weak"]', style: { "border-color": "#ff5c7a", "border-width": 4 } },
        { selector: "node:selected", style: { "overlay-color": "#ffffff", "overlay-opacity": 0.12, "border-width": 5 } },
        { selector: "node.flash", style: { "border-color": "#ff5c7a", "border-width": 7 } },
        { selector: "node.dim", style: { opacity: 0.18 } },
        {
          selector: "edge",
          style: { width: 2, "curve-style": "bezier", "target-arrow-shape": "triangle", "arrow-scale": 0.9 },
        },
        { selector: 'edge[type="tree"]', style: { "line-color": "#4a4f61", "target-arrow-color": "#4a4f61", "target-arrow-shape": "none", "curve-style": "taxi", "taxi-direction": "rightward" } },
        { selector: 'edge[type="prereq"]', style: { "line-color": "#9aa7ff", "target-arrow-color": "#9aa7ff", width: 2.5 } },
        { selector: 'edge[type="link"]', style: { "line-color": "#ffb86b", "target-arrow-color": "#ffb86b", "line-style": "dashed", width: 1.5, "curve-style": "unbundled-bezier", "control-point-distances": [60] } },
        { selector: "edge.dim", style: { opacity: 0.08 } },
      ],
    });
    this.cy.on("tap", "node", (e) => this.onSelect(e.target.id()));
    this.cy.on("tap", (e) => e.target === this.cy && this.onSelect(null));
  }

  render(v: Vault, subjectFilter: string | null, selected: string | null) {
    const now = Date.now();
    const color = (sid: string) => v.subjects.find((s) => s.id === sid)?.color ?? "#888";
    const nodes = v.nodes.filter((n) => !subjectFilter || n.subjectId === subjectFilter);
    const ids = new Set(nodes.map((n) => n.id));
    const els: cytoscape.ElementDefinition[] = [];
    for (const n of nodes) {
      const st = statusOf(v, n, now);
      els.push({ group: "nodes", data: { id: n.id, label: STATUS_ICON[st] + n.title, kind: n.kind, status: st, fill: STATUS_FILL[st], color: color(n.subjectId) } });
    }
    for (const n of nodes)
      if (n.parentId && ids.has(n.parentId))
        els.push({ group: "edges", data: { id: `tree:${n.id}`, source: n.parentId, target: n.id, type: "tree" } });
    for (const e of v.edges)
      if (ids.has(e.from) && ids.has(e.to))
        els.push({ group: "edges", data: { id: e.id, source: e.from, target: e.to, type: e.type } });

    const pan = this.cy.pan();
    const zoom = this.cy.zoom();
    const hadEls = this.cy.nodes().length > 0 && this.cy.nodes().length === nodes.length;
    this.cy.elements().remove();
    this.cy.add(els);
    // Раскладка как у дерева достижений: слева направо, межпредметные связи в раскладке не участвуют.
    this.cy
      .elements()
      .not('edge[type="link"]')
      .layout({ name: "dagre", rankDir: "LR", nodeSep: 28, rankSep: 70, animate: false } as cytoscape.LayoutOptions)
      .run();
    if (hadEls) {
      this.cy.pan(pan);
      this.cy.zoom(zoom);
    } else this.cy.fit(undefined, 40);
    if (selected) this.cy.$id(selected).select();
  }

  fit() {
    this.cy.fit(undefined, 40);
  }

  focus(id: string) {
    const n = this.cy.$id(id);
    if (!n.length) return;
    this.cy.$(":selected").unselect();
    n.select();
    this.cy.animate({ center: { eles: n }, zoom: Math.max(this.cy.zoom(), 0.9) }, { duration: 300 });
  }

  /** Подсветка просевших узлов после проваленного теста. */
  flash(ids: string[]) {
    let sel = this.cy.collection();
    for (const id of ids) sel = sel.union(this.cy.$id(id));
    sel.addClass("flash");
    setTimeout(() => sel.removeClass("flash"), 4000);
  }

  /** Показать окрестность узла, остальное притушить. */
  highlightNeighborhood(id: string | null) {
    this.cy.elements().removeClass("dim");
    if (!id) return;
    const n = this.cy.$id(id);
    if (!n.length) return;
    const keep = n.closedNeighborhood();
    this.cy.elements().not(keep).addClass("dim");
  }
}
