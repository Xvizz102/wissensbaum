import "./styles.css";
import type { App } from "./app";
import { el, esc } from "./app";
import { MapView, type MapMode } from "./graph";
import { setLang, t } from "./i18n";
import { loadSettings, loadVault, saveVault, vaultMtime } from "./store";
import { stats } from "./progress";
import { renderChat } from "./ui/chat";
import { renderPanel } from "./ui/panel";
import { renderList } from "./ui/list";
import { openSettings } from "./ui/settings";
import { startUpdater } from "./updater";

async function boot() {
  const settings = await loadSettings();
  setLang(settings.lang);
  const vault = await loadVault();

  const root = document.getElementById("app")!;
  root.innerHTML = `
    <header class="top">
      <div class="logo">🌳 Wissensbaum</div>
      <select class="subject"></select>
      <div class="stats"></div>
      <div class="spacer"></div>
      <button class="btn ghost mode"></button>
      <button class="btn ghost fit">⤢ <span data-t="fit"></span></button>
      <button class="btn ghost gear">⚙</button>
    </header>
    <main>
      <section class="left">
        <div class="tabs"><button data-view="map" class="on"></button><button data-view="list"></button></div>
        <div class="map"></div>
        <div class="listview" hidden></div>
        <div class="map-empty" hidden></div>
        <div class="legend"></div>
      </section>
      <aside class="right">
        <div class="tabs"><button data-side="chat" class="on"></button><button data-side="node"></button></div>
        <div class="chat"></div>
        <div class="panel" hidden></div>
      </aside>
    </main>
    <div class="toast" hidden></div>`;

  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const map = new MapView(q(".map"), (localStorage.getItem("wb.mode") as MapMode) || "stars");
  let lastWrite = 0;

  const app: App = {
    vault,
    settings,
    selected: null,
    subject: null,
    map,
    rerender,
    select(id, focus) {
      app.selected = id;
      if (id) side("node");
      if (focus && id) {
        if (app.subject && app.vault.nodes.find((n) => n.id === id)?.subjectId !== app.subject) {
          app.subject = null;
          rerender();
        }
        view("map");
        map.focus(id);
      }
      map.highlightNeighborhood(id);
      renderPanel(q(".panel"), app);
    },
    async persist() {
      await saveVault(app.vault);
      lastWrite = await vaultMtime();
    },
    toast(msg) {
      const tEl = q(".toast");
      tEl.textContent = msg;
      tEl.hidden = false;
      setTimeout(() => (tEl.hidden = true), 4000);
    },
  };
  map.onSelect = (id) => app.select(id);

  function labels() {
    root.querySelectorAll<HTMLElement>("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t!)));
    root.querySelector(".zoom-ctl")?.setAttribute("title", t("nav_hint"));
    q(".mode").textContent = map.mode === "stars" ? "🌳 " + t("tree_view") : "✦ " + t("star_view");
    q('[data-view="map"]').textContent = "🗺 " + t("map");
    q('[data-view="list"]').textContent = "☰ " + t("list");
    q('[data-side="chat"]').textContent = "💬 " + t("chat");
    q('[data-side="node"]').textContent = "◉ " + t("node");
    q(".legend").innerHTML = ["available", "mastered", "rusty", "weak", "locked"]
      .map((s) => `<span><i class="dot st-${s}"></i>${t(s)}</span>`)
      .join("") + `<span><i class="ln prereq"></i>${t("prereq")}</span><span><i class="ln link"></i>${t("link")}</span>`;
  }

  function rerender() {
    const sel = q<HTMLSelectElement>(".subject");
    sel.innerHTML = `<option value="">${t("all_subjects")}</option>` +
      app.vault.subjects.map((s) => `<option value="${esc(s.id)}" ${app.subject === s.id ? "selected" : ""}>${esc(s.title)}</option>`).join("");
    const st = stats(app.vault);
    q(".stats").innerHTML = `<span class="st-mastered">★ ${st.mastered}</span><span class="st-available">◯ ${st.available}</span><span class="st-rusty">⟳ ${st.rusty}</span><span class="st-weak">⚠ ${st.weak}</span><span class="st-locked">🔒 ${st.locked}</span>`;
    map.render(app.vault, app.subject, app.selected);
    const empty = q(".map-empty");
    empty.hidden = app.vault.nodes.length > 0;
    empty.textContent = t("map_empty");
    renderPanel(q(".panel"), app);
    if (!q(".listview").hidden) renderList(q(".listview"), app);
  }

  function view(v: "map" | "list") {
    q('[data-view="map"]').classList.toggle("on", v === "map");
    q('[data-view="list"]').classList.toggle("on", v === "list");
    q(".map").hidden = v !== "map";
    q(".listview").hidden = v !== "list";
    if (v === "list") renderList(q(".listview"), app);
    else map.cy.resize();
  }
  function side(s: "chat" | "node") {
    q('[data-side="chat"]').classList.toggle("on", s === "chat");
    q('[data-side="node"]').classList.toggle("on", s === "node");
    q(".chat").hidden = s !== "chat";
    q(".panel").hidden = s !== "node";
  }

  root.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view as "map")));
  root.querySelectorAll<HTMLElement>("[data-side]").forEach((b) => b.addEventListener("click", () => side(b.dataset.side as "chat")));
  q<HTMLSelectElement>(".subject").addEventListener("change", (e) => {
    app.subject = (e.target as HTMLSelectElement).value || null;
    map.cy.elements().remove();
    rerender();
  });
  q(".fit").addEventListener("click", () => map.fit(true));
  q(".mode").addEventListener("click", () => {
    map.setMode(map.mode === "stars" ? "tree" : "stars");
    localStorage.setItem("wb.mode", map.mode);
    labels();
    rerender();
  });
  q(".gear").addEventListener("click", () =>
    openSettings(app, () => {
      labels();
      renderChat(q(".chat"), app);
      rerender();
    }),
  );

  labels();
  renderChat(q(".chat"), app);
  rerender();
  lastWrite = await vaultMtime();

  // Если карту поменял внешний агент через MCP — перечитываем.
  setInterval(async () => {
    const m = await vaultMtime();
    if (m && m !== lastWrite) {
      lastWrite = m;
      app.vault = await loadVault();
      renderChat(q(".chat"), app);
      rerender();
      app.toast(t("reload_ext"));
    }
  }, 2500);
}

startUpdater();
boot().catch((e) => {
  document.body.append(el("pre", "fatal", esc(String(e?.stack ?? e))));
});
