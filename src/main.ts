import "./styles.css";
import type { App } from "./app";
import { el, esc } from "./app";
import { MapView, type MapMode } from "./graph";
import { setLang, t } from "./i18n";
import { loadSettings, loadVault, saveVault, vaultMtime } from "./store";
import { dropStaleAnswers, merge3 } from "./sync";
import { guardLinks } from "./links";
import { stats, statusOf } from "./progress";
import { renderChat } from "./ui/chat";
import { renderPanel } from "./ui/panel";
import { renderList } from "./ui/list";
import { renderCheck, isRunningCheck } from "./ui/check";
import { openNode, lessonOpen } from "./ui/lesson";
import { nextInSubject, nextSteps } from "./path";
import { openSettings } from "./ui/settings";
import { openPalette, openShortcuts } from "./ui/palette";
import { renderWelcome } from "./ui/welcome";
import { startUpdater } from "./updater";
import { demoVault } from "./demo";

const LS = {
  get: (k: string) => localStorage.getItem("wb." + k),
  set: (k: string, v: string) => localStorage.setItem("wb." + k, v),
};

async function boot() {
  const settings = await loadSettings();
  setLang(settings.lang);
  // Время берём до чтения: запись, попавшая между ними, не потеряется.
  let lastWrite = await vaultMtime();
  const vault = await loadVault();
  let base = JSON.stringify(vault);
  guardLinks();

  const root = document.getElementById("app")!;
  root.innerHTML = `
    <header class="top">
      <div class="logo"><i></i>Wissensbaum</div>
      <select class="subject" title="${t("subject")}"></select>
      <button class="search-pill" title="Ctrl+K"><span data-t="search_any"></span><kbd>Ctrl K</kbd></button>
      <button class="learn-next" hidden></button>
      <div class="spacer"></div>
      <button class="review-chip" hidden></button>
      <div class="stats"></div>
      <button class="btn ghost mode"></button>
      <button class="btn ghost help" title="?">?</button>
      <button class="btn ghost gear" title="${t("settings")}">⚙</button>
      <button class="btn ghost side-toggle" title="Ctrl+B"></button>
    </header>
    <main>
      <section class="left">
        <div class="tabs"><button data-view="map" class="on"></button><button data-view="list"></button><button data-view="check"></button></div>
        <div class="map"></div>
        <div class="listview" hidden></div>
        <div class="checkview" hidden></div>
        <div class="welcome-slot"></div>
        <div class="legend"></div>
      </section>
      <div class="resizer" title="${t("drag_resize")}"></div>
      <aside class="right">
        <div class="tabs"><button data-side="chat" class="on"></button><button data-side="node"></button></div>
        <div class="chat"></div>
        <div class="panel" hidden></div>
      </aside>
    </main>
    <div class="toast" hidden></div>`;

  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const main = q("main");
  const map = new MapView(q(".map"), (LS.get("mode") as MapMode) || "stars");
  let toastTimer = 0;

  // Все обращения к файлу — по очереди.
  let queue: Promise<unknown> = Promise.resolve();
  const locked = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };
  /** Подмешать то, что записал другой (MCP). true — карта изменилась. */
  async function pull() {
    const m = await vaultMtime();
    if (!m || m === lastWrite) return false;
    const disk = await loadVault();
    const next = JSON.stringify(disk);
    const oldTests = structuredClone(app.vault.tests);
    merge3(JSON.parse(base), app.vault, disk);
    for (const x of app.vault.tests) dropStaleAnswers(app.vault, oldTests.find((o) => o.id === x.id), x);
    base = next;
    lastWrite = m;
    app.undo = null; // откат после чужой правки стёр бы и её
    return true;
  }

  const app: App = {
    vault,
    settings,
    selected: null,
    subject: LS.get("subject") || null,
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
      try {
        await locked(async () => {
          await pull();
          await saveVault(app.vault);
          base = JSON.stringify(app.vault);
          lastWrite = await vaultMtime();
        });
      } catch (e) {
        app.toast(`⚠ ${(e as Error).message ?? e}`);
        throw e;
      }
    },
    toast(msg) {
      const tEl = q(".toast");
      tEl.textContent = msg;
      tEl.hidden = false;
      tEl.style.animation = "none";
      void tEl.offsetWidth;
      tEl.style.animation = "";
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => (tEl.hidden = true), 3500);
    },
    openSettings: () => openSettings(app, onSettings),
    focusChat() {
      setSide(true);
      side("chat");
      setTimeout(() => q<HTMLTextAreaElement>(".chat textarea").focus(), 50);
    },
    async loadDemo() {
      app.vault = demoVault();
      await app.persist();
      rerender();
    },
    nextReview,
    openNode(id) {
      const n = app.vault.nodes.find((x) => x.id === id);
      if (n) LS.set("lastSubject", n.subjectId);
      openNode(app, id);
    },
  };
  if (app.subject && !vault.subjects.some((s) => s.id === app.subject)) app.subject = null;
  map.onSelect = (id) => id !== "__hub" && app.select(id);
  map.onOpen = (id) => app.openNode(id);
  if (import.meta.env.DEV) (window as unknown as { __map: MapView }).__map = map; // для автотестов

  function onSettings() {
    labels();
    renderChat(q(".chat"), app);
    rerender();
  }

  function labels() {
    root.querySelectorAll<HTMLElement>("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t!)));
    root.querySelector(".zoom-ctl")?.setAttribute("title", t("nav_hint"));
    q(".mode").textContent = map.mode === "stars" ? t("tree_view") : t("star_view");
    q('[data-view="map"]').textContent = t("map");
    q('[data-view="list"]').textContent = t("list");
    q('[data-view="check"]').textContent = t("chk_tab");
    q('[data-side="chat"]').textContent = t("chat");
    q('[data-side="node"]').textContent = t("node");
    q(".legend").innerHTML = ["available", "mastered", "rusty", "weak", "locked"]
      .map((s) => `<span><i class="dot st-${s}"></i>${t(s)}</span>`)
      .join("") + `<span><i class="ln prereq"></i>${t("prereq")}</span><span><i class="ln link"></i>${t("link")}</span>`;
  }

  /** Темы, которые пора повторить: заржавевшие и просевшие. */
  function reviewQueue() {
    return app.vault.nodes.filter((n) => {
      const s = statusOf(app.vault, n);
      return s === "rusty" || s === "weak";
    });
  }
  let reviewIdx = 0;
  function nextReview() {
    const list = reviewQueue();
    if (!list.length) return app.toast(t("nothing_to_review"));
    const n = list[reviewIdx++ % list.length];
    app.select(n.id, true);
  }

  function rerender() {
    const sel = q<HTMLSelectElement>(".subject");
    sel.innerHTML = `<option value="">${t("all_subjects")}</option>` +
      app.vault.subjects.map((s) => `<option value="${esc(s.id)}" ${app.subject === s.id ? "selected" : ""}>${esc(s.title)}</option>`).join("");
    sel.hidden = app.vault.subjects.length < 2;
    const st = stats(app.vault);
    q(".stats").innerHTML = app.vault.nodes.length
      ? `<span class="st-mastered" title="${t("mastered")}">★ ${st.mastered}</span><span class="st-available" title="${t("available")}">◯ ${st.available}</span><span class="st-locked" title="${t("locked")}">◌ ${st.locked}</span>`
      : "";
    // Главная кнопка: что учить прямо сейчас (в выбранном или последнем предмете).
    const pick = app.subject ?? LS.get("lastSubject");
    const nx = (pick && nextInSubject(app.vault, pick)) || nextSteps(app.vault)[0];
    const ln = q(".learn-next");
    ln.hidden = !nx;
    if (nx) {
      ln.innerHTML = `<b>▶ ${esc(t("learn_next"))}</b><span>${esc(nx.title)}</span>`;
      ln.dataset.id = nx.id;
      ln.title = (app.vault.subjects.find((x) => x.id === nx.subjectId)?.title ?? "") + " · N";
    }
    const rq = reviewQueue().length;
    const chip = q(".review-chip");
    chip.hidden = rq === 0;
    chip.textContent = `⟳ ${t("review_today")}: ${rq}`;
    map.render(app.vault, app.subject, app.selected);
    renderWelcome(q(".welcome-slot"), app);
    q(".legend").hidden = q(".map").hidden || app.vault.nodes.length === 0;
    renderPanel(q(".panel"), app);
    if (!q(".listview").hidden) renderList(q(".listview"), app);
    if (!q(".checkview").hidden && !isRunningCheck()) renderCheck(q(".checkview"), app);
  }

  function view(v: "map" | "list" | "check") {
    for (const k of ["map", "list", "check"]) q(`[data-view="${k}"]`).classList.toggle("on", v === k);
    q(".map").hidden = v !== "map";
    q(".listview").hidden = v !== "list";
    q(".checkview").hidden = v !== "check";
    q(".legend").hidden = v !== "map" || app.vault.nodes.length === 0;
    q(".welcome-slot").hidden = v !== "map";
    if (v === "list") renderList(q(".listview"), app);
    else if (v === "check") renderCheck(q(".checkview"), app);
    else map.cy.resize();
    LS.set("view", v);
  }
  function side(s: "chat" | "node") {
    q('[data-side="chat"]').classList.toggle("on", s === "chat");
    q('[data-side="node"]').classList.toggle("on", s === "node");
    q(".chat").hidden = s !== "chat";
    q(".panel").hidden = s !== "node";
    LS.set("side", s);
  }

  // Правая панель: свернуть/развернуть и потянуть ширину. Всё запоминается.
  function setSide(open: boolean) {
    main.classList.toggle("side-closed", !open);
    q(".side-toggle").textContent = open ? "⇥" : "⇤";
    q(".side-toggle").title = (open ? t("hide_panel") : t("show_panel")) + " (Ctrl+B)";
    LS.set("sideOpen", open ? "1" : "0");
    // Карта подстраивается после анимации ширины.
    setTimeout(() => map.cy.resize(), 380);
  }
  const savedW = Number(LS.get("sideW"));
  if (savedW >= 300) document.documentElement.style.setProperty("--side-w", savedW + "px");
  q(".resizer").addEventListener("pointerdown", (e) => {
    const r = e.currentTarget as HTMLElement;
    r.setPointerCapture(e.pointerId);
    main.classList.add("resizing");
    const move = (ev: PointerEvent) => {
      const w = Math.min(Math.max(window.innerWidth - ev.clientX, 300), window.innerWidth * 0.6);
      document.documentElement.style.setProperty("--side-w", w + "px");
      map.cy.resize();
    };
    const up = () => {
      main.classList.remove("resizing");
      r.removeEventListener("pointermove", move);
      LS.set("sideW", String(parseInt(getComputedStyle(document.documentElement).getPropertyValue("--side-w"))));
    };
    r.addEventListener("pointermove", move);
    r.addEventListener("pointerup", up, { once: true });
  });

  root.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view as "map")));
  root.querySelectorAll<HTMLElement>("[data-side]").forEach((b) => b.addEventListener("click", () => side(b.dataset.side as "chat")));
  q<HTMLSelectElement>(".subject").addEventListener("change", (e) => {
    app.subject = (e.target as HTMLSelectElement).value || null;
    LS.set("subject", app.subject ?? "");
    map.cy.elements().remove();
    rerender();
  });
  q(".mode").addEventListener("click", () => {
    map.setMode(map.mode === "stars" ? "tree" : "stars");
    LS.set("mode", map.mode);
    labels();
    rerender();
  });
  q(".gear").addEventListener("click", app.openSettings);
  q(".help").addEventListener("click", () => openShortcuts());
  q(".search-pill").addEventListener("click", () => openPalette(app));
  q(".review-chip").addEventListener("click", nextReview);
  q(".learn-next").addEventListener("click", () => q(".learn-next").dataset.id && app.openNode(q(".learn-next").dataset.id!));
  q(".side-toggle").addEventListener("click", () => setSide(main.classList.contains("side-closed")));

  // Глобальные клавиши (не мешают печатать в полях).
  window.addEventListener("keydown", (e) => {
    const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openPalette(app);
    } else if (mod && e.key.toLowerCase() === "b") {
      e.preventDefault();
      setSide(main.classList.contains("side-closed"));
    } else if (mod && e.key === ",") {
      e.preventDefault();
      app.openSettings();
    } else if (lessonOpen()) {
      return;
    } else if (e.key === "Escape" && !document.querySelector(".modal, .palette")) {
      if (app.selected) app.select(null);
    } else if (!typing && !mod && !document.querySelector(".modal, .palette")) {
      if (e.key === "/") {
        e.preventDefault();
        openPalette(app);
      } else if (e.key === "?") openShortcuts();
      else if (e.key.toLowerCase() === "r" || e.key.toLowerCase() === "к") nextReview();
      else if ((e.key.toLowerCase() === "n" || e.key.toLowerCase() === "т") && q(".learn-next").dataset.id) app.openNode(q(".learn-next").dataset.id!);
      else if (e.key.toLowerCase() === "c" || e.key.toLowerCase() === "с") {
        e.preventDefault();
        app.focusChat();
      }
    }
  });

  labels();
  renderChat(q(".chat"), app);
  setSide(LS.get("sideOpen") !== "0");
  side((LS.get("side") as "chat" | "node") === "node" ? "node" : "chat");
  rerender();
  const hadView = !!localStorage.getItem(`wb.view.${map.mode}`);
  map.restoreView(); // вернуть масштаб и положение с прошлого запуска
  if (!hadView) setTimeout(() => map.fit(), 420); // после анимации панели
  const lastView = LS.get("view");
  if (lastView === "list" || lastView === "check") view(lastView); // вернуть масштаб и положение с прошлого запуска

  // Если карту поменял внешний агент через MCP — перечитываем.
  let broken = false;
  setInterval(async () => {
    try {
      const chatLen = app.vault.chat.length;
      if (!(await locked(pull))) return;
      broken = false;
      // Чат перерисовываем, только если он правда поменялся: иначе пропадёт набранный текст.
      if (app.vault.chat.length !== chatLen) renderChat(q(".chat"), app);
      rerender();
      app.toast(t("reload_ext"));
    } catch (e) {
      if (!broken) app.toast(`⚠ ${(e as Error).message ?? e}`);
      broken = true;
    }
  }, 2500);
}

startUpdater();
boot().catch((e) => {
  document.body.append(el("pre", "fatal", esc(String(e?.stack ?? e))));
});
