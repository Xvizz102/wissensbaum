import type { Settings, Vault } from "./types";
import { saveVault } from "./store";
import type { MapView } from "./graph";

/** Общее состояние приложения: одна карта, одни настройки, один выбранный узел. */
export interface App {
  vault: Vault;
  settings: Settings;
  selected: string | null;
  subject: string | null;
  map: MapView;
  rerender: () => void;
  select: (id: string | null, focus?: boolean) => void;
  persist: () => Promise<void>;
  toast: (msg: string) => void;
  openSettings: () => void;
  focusChat: () => void;
  loadDemo: () => Promise<void>;
  nextReview: () => void;
  /** Открыть урок темы или обзор главы на весь экран. */
  openNode: (id: string) => void;
  /** Снимок карты до последнего изменения от ИИ — для кнопки «Откатить». */
  undo?: { snapshot: string; label: string } | null;
}

export async function persist(app: App) {
  await saveVault(app.vault);
}

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

/** Закрыть окно с мягким исчезновением. */
export function closeModal(m: HTMLElement) {
  m.classList.add("closing");
  setTimeout(() => m.remove(), 160);
}

/** Окно закрывается по Esc и по клику на фон. */
export function dismissable(m: HTMLElement, onClose: () => void = () => closeModal(m)) {
  m.addEventListener("mousedown", (e) => {
    if (e.target === m) onClose();
  });
  const esc = (e: KeyboardEvent) => {
    if (e.key === "Escape" && document.body.contains(m)) {
      e.stopPropagation();
      onClose();
    }
    if (!document.body.contains(m)) window.removeEventListener("keydown", esc, true);
  };
  window.addEventListener("keydown", esc, true);
}
