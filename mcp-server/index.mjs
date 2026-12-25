#!/usr/bin/env node
// MCP-коннектор Wissensbaum.
// Агент (Claude Desktop / Claude Code / любой MCP-клиент) читает и строит карту знаний
// в том же vault.json, что и приложение. Приложение подхватывает изменения само.
//
// Запуск: node mcp-server/index.mjs   (stdio)
// Путь к карте: переменная WISSENSBAUM_VAULT, иначе папка данных приложения.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const markers = JSON.parse(fs.readFileSync(path.join(here, "..", "src", "ai", "markers.json"), "utf8"));

const APP_ID = "app.wissensbaum.desktop";
function defaultVault() {
  const home = os.homedir();
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), APP_ID, "vault.json");
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", APP_ID, "vault.json");
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"), APP_ID, "vault.json");
}
const VAULT = process.env.WISSENSBAUM_VAULT || defaultVault();

const empty = () => ({ version: 1, subjects: [], nodes: [], edges: [], tests: [], attempts: [], chat: [] });
function load() {
  // Пустую карту отдаём, только если файла ещё нет. Иначе первая же запись стёрла бы всё.
  let raw;
  try {
    raw = fs.readFileSync(VAULT, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return empty();
    throw e;
  }
  try {
    return { ...empty(), ...JSON.parse(raw.replace(/^\uFEFF/, "")) };
  } catch (e) {
    throw new Error(`Файл карты повреждён, ничего не меняю: ${VAULT} (${e.message})`);
  }
}
function save(v) {
  fs.mkdirSync(path.dirname(VAULT), { recursive: true });
  const tmp = VAULT + ".mcp.tmp"; // не общий с приложением
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, VAULT);
}
const ok = (x) => ({ content: [{ type: "text", text: typeof x === "string" ? x : JSON.stringify(x, null, 2) }] });
const uid = (p) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const PALETTE = ["#8ea7d9", "#e0b07a", "#86c9a5", "#d88fa8", "#b39ddb", "#74bfcf", "#d9c97c"];

function createsCycle(edges, from, to) {
  const stack = [to];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of edges) if (e.type === "prereq" && e.from === cur) stack.push(e.to);
  }
  return false;
}

function digest(v) {
  const lines = [];
  for (const s of v.subjects) {
    lines.push(`SUBJECT ${s.id} "${s.title}"`);
    for (const n of v.nodes.filter((n) => n.subjectId === s.id)) {
      const st = n.weak ? "weak" : n.masteredAt ? "mastered" : "open";
      lines.push(`  ${n.kind.toUpperCase()} ${n.id}${n.parentId ? ` parent=${n.parentId}` : ""} [${st}] "${n.title}" kw=[${(n.keywords ?? []).join(", ")}]${v.tests.some((t) => t.nodeId === n.id) ? " +test" : ""}`);
    }
  }
  for (const e of v.edges) lines.push(`EDGE ${e.type} ${e.from} -> ${e.to}`);
  return lines.join("\n") || "(карта пуста)";
}

const RULES = `Правила построения карты Wissensbaum:
- Предмет → главы (kind=chapter) → темы (kind=topic). Ветвление: у подтемы parentId = родительская тема.
- У первой темы главы в summary перечисли входные знания.
- prereq: текст ссылается на ранее пройденное («wie bereits bekannt», «vgl. Kapitel 3»). from = старая тема, to = новая. Запирает to.
- link: межпредметное использование («mithilfe von», «verwendet»). from = источник знания, to = где применяется. Ничего не запирает.
- Сначала вызови find_link_candidates на тексте материала, затем по каждому предложению реши тип связи сам. evidence = исходное предложение.
- Тест темы: 5–8 вопросов, все векторы recall/apply/find_error/explain/transfer. Тест главы: 10–15 вопросов по всем темам. targetNodeIds обязателен — при провале подсвечиваются только эти узлы. passThreshold 0.8.
- id: "<subject>.<slug>", тесты "t.<node id>". Перед созданием проверь get_map, чтобы не плодить дубли.`;

const server = new McpServer({ name: "wissensbaum", version: "0.1.0" });

server.registerTool("get_rules", { description: "Правила, по которым строится карта знаний. Прочитай перед первым изменением." }, async () => ok(RULES));

server.registerTool(
  "get_map",
  { description: "Сжатый вид всей карты: предметы, главы, темы, статусы, связи. full=true — весь JSON.", inputSchema: { full: z.boolean().optional() } },
  async ({ full }) => {
    const v = load();
    return ok(full ? v : `vault: ${VAULT}\n${digest(v)}`);
  },
);

server.registerTool(
  "get_node",
  { description: "Узел целиком: конспект, связи, тест, попытки.", inputSchema: { id: z.string() } },
  async ({ id }) => {
    const v = load();
    const n = v.nodes.find((x) => x.id === id);
    if (!n) return ok(`Нет узла ${id}`);
    const test = v.tests.find((t) => t.nodeId === id);
    return ok({
      node: n,
      edges: v.edges.filter((e) => e.from === id || e.to === id),
      test,
      attempts: test ? v.attempts.filter((a) => a.testId === test.id) : [],
    });
  },
);

server.registerTool(
  "find_link_candidates",
  { description: "Первый фильтр: находит в тексте предложения с маркерами пререквизитов и межпредметных связей. Тип связи окончательно решаешь ты.", inputSchema: { text: z.string() } },
  async ({ text }) => {
    const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?…])\s+(?=[A-ZÄÖÜА-ЯЁ0-9„"«(])/u);
    const out = [];
    for (const s of sentences) {
      const low = s.toLowerCase();
      const p = markers.prereq.find((m) => low.includes(m));
      if (p) out.push({ guess: "prereq", marker: p, sentence: s.trim() });
      else {
        const l = markers.link.find((m) => low.includes(m));
        if (l) out.push({ guess: "link", marker: l, sentence: s.trim() });
      }
    }
    return ok(out);
  },
);

server.registerTool(
  "add_subject",
  { description: "Добавить предмет (Mathematik, BWL…).", inputSchema: { id: z.string(), title: z.string(), color: z.string().optional() } },
  async ({ id, title, color }) => {
    const v = load();
    if (!v.subjects.find((s) => s.id === id)) v.subjects.push({ id, title, color: color ?? PALETTE[v.subjects.length % PALETTE.length] });
    save(v);
    return ok(`ok: ${id}`);
  },
);

server.registerTool(
  "upsert_node",
  {
    description: "Создать или обновить главу/тему. Урок темы: content (теория, md, формулы $…$/$$…$$), goals, minutes, examples, tasks. Контрольную темы — через upsert_test scope=topic.",
    inputSchema: {
      id: z.string(),
      subjectId: z.string(),
      parentId: z.string().optional(),
      support: z.boolean().optional().describe("Вспомогательная тема: по желанию, ничего не запирает"),
      supportFor: z.string().optional().describe("id основной темы для вспомогательной"),
      kind: z.enum(["chapter", "topic"]),
      title: z.string(),
      summary: z.string().optional(),
      content: z.string().optional().describe("Конспект в Markdown"),
      keywords: z.array(z.string()).optional(),
      sources: z.array(z.string()).optional(),
      goals: z.array(z.string()).optional().describe("2–4 пункта: что научишься"),
      minutes: z.number().optional().describe("Сколько минут займёт урок"),
      examples: z.array(z.object({ title: z.string().optional(), problem: z.string(), solution: z.string(), explanation: z.string().optional() })).optional().describe("Разобранные примеры (md, формулы $…$)"),
      tasks: z.array(z.object({
        id: z.string(), kind: z.enum(["number", "choice", "open"]).optional(), prompt: z.string(), options: z.array(z.string()).optional(),
        answer: z.union([z.string(), z.number()]).optional(), tolerance: z.number().optional(), hint: z.string().optional(), solution: z.string().optional(),
        parts: z.array(z.object({
          id: z.string(), kind: z.enum(["number", "choice", "open"]), prompt: z.string(), options: z.array(z.string()).optional(),
          answer: z.union([z.string(), z.number()]), tolerance: z.number().optional(), hint: z.string().optional(), solution: z.string().optional(),
        })).optional().describe("Многошаговая задача: prompt — общее условие, части по очереди"),
      })).optional().describe("Задачи для самостоятельного решения"),
    },
  },
  async (a) => {
    const v = load();
    if (!v.subjects.find((s) => s.id === a.subjectId)) return ok(`Сначала add_subject ${a.subjectId}`);
    const ex = v.nodes.find((n) => n.id === a.id);
    if (ex) for (const [k, val] of Object.entries(a)) { if (val !== undefined) ex[k] = val; }
    else v.nodes.push({ summary: "", content: "", keywords: [], sources: [], ...a });
    save(v);
    return ok(`${ex ? "updated" : "created"}: ${a.id}`);
  },
);

server.registerTool(
  "add_edge",
  {
    description: "Связь между узлами. prereq — запирает `to`, пока `from` не закрыт. link — боковая межпредметная связь.",
    inputSchema: {
      from: z.string(),
      to: z.string(),
      type: z.enum(["prereq", "link"]),
      evidence: z.string().optional().describe("Предложение из материала"),
      keyword: z.string().optional(),
    },
  },
  async ({ from, to, type, evidence, keyword }) => {
    const v = load();
    if (!v.nodes.find((n) => n.id === from) || !v.nodes.find((n) => n.id === to)) return ok("Нет такого узла");
    if (type === "prereq" && createsCycle(v.edges, from, to)) return ok("Отказ: получится цикл пререквизитов");
    const ex = v.edges.find((e) => e.from === from && e.to === to);
    if (ex) Object.assign(ex, { type, evidence, keyword });
    else v.edges.push({ id: uid("e"), from, to, type, evidence, keyword });
    save(v);
    return ok(`ok: ${type} ${from} -> ${to}`);
  },
);

server.registerTool(
  "remove_edge",
  { description: "Удалить связь.", inputSchema: { from: z.string(), to: z.string() } },
  async ({ from, to }) => {
    const v = load();
    v.edges = v.edges.filter((e) => !(e.from === from && e.to === to));
    save(v);
    return ok("ok");
  },
);

const Question = z.object({
  id: z.string(),
  vector: z.enum(["recall", "apply", "find_error", "explain", "transfer"]),
  prompt: z.string(),
  kind: z.enum(["open", "choice", "number"]),
  options: z.array(z.string()).optional(),
  answer: z.union([z.string(), z.number()]).describe("choice: индекс верного; number: число; open: эталон"),
  tolerance: z.number().optional(),
  context: z.string().optional().describe("Общий кейс (md) над вопросом; одинаковый у цепочки вопросов"),
  rubric: z.string().optional(),
  targetNodeIds: z.array(z.string()),
});

server.registerTool(
  "upsert_test",
  {
    description: "Комплексный тест темы (scope=topic), итоговый тест главы (scope=chapter) или проверочный тест всего предмета (scope=subject, nodeId = id предмета, вопросы по порядку тем, у каждого targetNodeIds = одна тема) или часть итоговой КР (scope=exam, nodeId = id предмета).",
    inputSchema: {
      id: z.string(),
      nodeId: z.string(),
      scope: z.enum(["topic", "chapter", "subject", "exam"]),
      minutes: z.number().positive().optional().describe("Часть итоговой КР (scope=exam, nodeId = id предмета): лимит в минутах"),
      passThreshold: z.number().min(0).max(1).default(0.8),
      questions: z.array(Question).min(1),
    },
  },
  async (test) => {
    const v = load();
    if (test.scope === "subject") {
      if (!v.subjects.find((s) => s.id === test.nodeId)) return ok(`Нет предмета ${test.nodeId}`);
      const own = new Set(v.nodes.filter((n) => n.subjectId === test.nodeId).map((n) => n.id));
      const bad = test.questions.filter((q) => !q.targetNodeIds.length || q.targetNodeIds.some((id) => !own.has(id)));
      if (bad.length) return ok(`Вопросы ${bad.map((q) => q.id).join(", ")} ссылаются на темы не из этого предмета`);
    } else if (test.scope === "exam") {
      if (!v.subjects.find((s) => s.id === test.nodeId)) return ok(`Нет предмета ${test.nodeId}`);
    } else if (!v.nodes.find((n) => n.id === test.nodeId)) return ok(`Нет узла ${test.nodeId}`);
    const vectors = new Set(test.questions.map((q) => q.vector));
    // Ответы на переписанные вопросы больше не действуют.
    const old = v.tests.find((t) => t.id === test.id);
    const sig = (q) => JSON.stringify([q.kind, q.prompt, q.options, q.answer]);
    for (const q of old?.questions ?? []) {
      const next = test.questions.find((x) => x.id === q.id);
      if (next && sig(next) === sig(q)) continue;
      delete v.drafts?.[test.id]?.answers[q.id];
      if (test.scope === "subject") delete v.placement?.[test.nodeId]?.answers[q.id];
    }
    v.tests = v.tests.filter((t) => t.id !== test.id);
    v.tests.push(test);
    save(v);
    const missing = ["recall", "apply", "find_error", "explain", "transfer"].filter((x) => !vectors.has(x));
    return ok(`ok: ${test.questions.length} вопросов${missing.length ? `. Не покрыты векторы: ${missing.join(", ")}` : ""}`);
  },
);

server.registerTool(
  "get_progress",
  { description: "Прогресс: закрытые, просевшие и заржавевшие темы — чтобы предложить повторение." },
  async () => {
    const v = load();
    const now = Date.now();
    const rusty = v.nodes.filter((n) => n.masteredAt && now > new Date(n.masteredAt).getTime() + (n.reviewIntervalDays ?? 3) * 864e5);
    return ok({
      mastered: v.nodes.filter((n) => n.masteredAt).map((n) => n.id),
      weak: v.nodes.filter((n) => n.weak).map((n) => n.id),
      rusty: rusty.map((n) => n.id),
      lastAttempts: v.attempts.slice(-10),
    });
  },
);

await server.connect(new StdioServerTransport());
