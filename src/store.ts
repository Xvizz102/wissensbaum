import { t } from "./i18n";
import type { KEdge, Op, Settings, Vault } from "./types";
import { dropStaleAnswers } from "./sync";

// Работает и внутри Tauri (файлы на диске), и в обычном браузере (localStorage) —
// так оболочку можно гонять через `npm run dev` без сборки Rust.
const isTauri = () => "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const emptyVault = (): Vault => ({
  version: 1,
  subjects: [],
  nodes: [],
  edges: [],
  tests: [],
  attempts: [],
  chat: [],
});

export const defaultSettings = (): Settings => ({
  lang: "de",
  langV: 2,
  provider: "none",
  anthropic: { apiKey: "", model: "claude-sonnet-5-5" },
  openai: { apiKey: "", model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
  firstReviewDays: 3,
});

export async function loadVault(): Promise<Vault> {
  let raw: string | null;
  if (isTauri()) raw = await invoke<string | null>("read_vault");
  else raw = localStorage.getItem("wb.vault");
  // Первый запуск — пустая карта. Её наполняет ИИ из главного чата.
  if (!raw) return emptyVault();
  try {
    return normalizeVault({ ...emptyVault(), ...JSON.parse(raw.replace(/^\uFEFF/, "")) });
  } catch (e) {
    // Не затираем испорченный файл пустой картой — пусть человек увидит ошибку.
    throw new Error(`${t("vault_broken")}: ${(e as Error).message}`);
  }
}

export async function saveVault(v: Vault): Promise<void> {
  const raw = JSON.stringify(v, null, 2);
  if (isTauri()) await invoke("write_vault", { contents: raw });
  else localStorage.setItem("wb.vault", raw);
}

/**
 * Карту пишут ИИ, MCP-агент и человек руками: добиваем пропущенные поля и не пускаем
 * в разметку то, что должно быть числом или цветом.
 */
export function normalizeVault(v: Vault): Vault {
  v.subjects.forEach((s, i) => {
    if (!/^#[0-9a-f]{3,8}$/i.test(s.color ?? "")) s.color = pickColor(i);
  });
  for (const n of v.nodes) {
    n.title = String(n.title ?? n.id);
    n.summary ??= "";
    n.content ??= "";
    if (!Array.isArray(n.keywords)) n.keywords = [];
    if (!Array.isArray(n.sources)) n.sources = [];
    for (const k of ["minutes", "reviewIntervalDays"] as const) {
      if (n[k] === undefined) continue;
      if (Number.isFinite(Number(n[k]))) n[k] = Number(n[k]);
      else delete n[k];
    }
  }
  v.tests = v.tests.filter((x) => Array.isArray(x.questions) && x.questions.length);
  for (const x of v.tests) {
    x.passThreshold = Number(x.passThreshold) > 0 && Number(x.passThreshold) <= 1 ? Number(x.passThreshold) : 0.8;
    if (x.minutes !== undefined) x.minutes = Number(x.minutes) || undefined;
    for (const q of x.questions) if (!Array.isArray(q.targetNodeIds)) q.targetNodeIds = [];
  }
  return v;
}

/** Время изменения файла: если его поменял MCP-сервер, приложение перечитает карту. */
export async function vaultMtime(): Promise<number> {
  if (!isTauri()) return 0;
  return invoke<number>("vault_mtime");
}

export async function vaultPath(): Promise<string> {
  if (!isTauri()) return "localStorage (браузер)";
  return invoke<string>("vault_path");
}

export async function loadSettings(): Promise<Settings> {
  let raw: string | null;
  if (isTauri()) raw = await invoke<string | null>("read_settings");
  else raw = localStorage.getItem("wb.settings");
  const d = defaultSettings();
  if (!raw) return d;
  const s = JSON.parse(raw);
  // С v0.8 интерфейс по умолчанию немецкий: старые настройки переводим один раз, дальше выбор за человеком.
  if (!s.langV) {
    s.lang = "de";
    s.langV = 2;
    saveSettings({ ...d, ...s }).catch(() => {});
  }
  return { ...d, ...s, anthropic: { ...d.anthropic, ...s.anthropic }, openai: { ...d.openai, ...s.openai } };
}

export async function saveSettings(s: Settings): Promise<void> {
  const raw = JSON.stringify(s, null, 2);
  if (isTauri()) await invoke("write_settings", { contents: raw });
  else localStorage.setItem("wb.settings", raw);
}

/** HTTP-запрос к ИИ. В Tauri идёт через Rust (нет CORS), в браузере — fetch. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ status: number; body: string }> {
  if (isTauri()) return invoke("http_post_json", { url, headers, body: JSON.stringify(body) });
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.text() };
}

export const uid = (p = "n") => `${p}_${Math.random().toString(36).slice(2, 9)}`;

/** Применяет операции ИИ к карте. Возвращает короткий журнал изменений. */
export function applyOps(v: Vault, ops: Op[]): string[] {
  const log: string[] = [];
  for (const o of ops) {
    switch (o.op) {
      case "add_subject": {
        if (!v.subjects.find((s) => s.id === o.id)) {
          v.subjects.push({ id: o.id, title: o.title, color: o.color ?? pickColor(v.subjects.length) });
          log.push(`+ ${t("subject")} «${o.title}»`);
        }
        break;
      }
      case "upsert_node": {
        const ex = v.nodes.find((n) => n.id === o.id);
        if (ex) {
          Object.assign(ex, stripUndef({ ...o, op: undefined }));
          log.push(`~ ${o.title}`);
        } else {
          v.nodes.push({
            id: o.id,
            subjectId: o.subjectId,
            parentId: o.parentId,
            kind: o.kind,
            title: o.title,
            summary: o.summary ?? "",
            content: o.content ?? "",
            keywords: o.keywords ?? [],
            sources: o.sources ?? [],
            ...stripUndef({ goals: o.goals, minutes: o.minutes, examples: o.examples, tasks: o.tasks, support: o.support, supportFor: o.supportFor }),
          });
          log.push(`+ ${o.kind === "chapter" ? t("kind_chapter") : t("kind_topic")} «${o.title}»`);
        }
        break;
      }
      case "add_edge": {
        if (!v.nodes.find((n) => n.id === o.from) || !v.nodes.find((n) => n.id === o.to)) break;
        if (o.type === "prereq" && createsCycle(v.edges, o.from, o.to)) {
          log.push(`! ${t("cycle_skipped")} ${o.from} → ${o.to}`);
          break;
        }
        const ex = v.edges.find((e) => e.from === o.from && e.to === o.to);
        if (ex) Object.assign(ex, { type: o.type, evidence: o.evidence, keyword: o.keyword });
        else v.edges.push({ id: uid("e"), from: o.from, to: o.to, type: o.type, evidence: o.evidence, keyword: o.keyword });
        log.push(`${o.type === "prereq" ? "⟶ " + t("prereq") : "⇢ " + t("link")} ${o.from} → ${o.to}`);
        break;
      }
      case "remove_edge": {
        v.edges = v.edges.filter((e) => !(e.from === o.from && e.to === o.to));
        break;
      }
      case "upsert_test": {
        if (!Array.isArray(o.test?.questions) || !o.test.questions.length) break;
        dropStaleAnswers(v, v.tests.find((x) => x.id === o.test.id), o.test);
        v.tests = v.tests.filter((t) => t.id !== o.test.id);
        v.tests.push(o.test);
        log.push(`✎ ${t("test_word")} (${o.test.questions.length}) → ${o.test.nodeId}`);
        break;
      }
    }
  }
  normalizeVault(v);
  return log;
}

function createsCycle(edges: KEdge[], from: string, to: string): boolean {
  // Новый пререквизит from→to создаёт цикл, если из to уже достижим from.
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of edges) if (e.type === "prereq" && e.from === cur) stack.push(e.to);
  }
  return false;
}

function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

const PALETTE = ["#8ea7d9", "#e0b07a", "#86c9a5", "#d88fa8", "#b39ddb", "#74bfcf", "#d9c97c"];
export const pickColor = (i: number) => PALETTE[i % PALETTE.length];
