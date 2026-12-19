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
