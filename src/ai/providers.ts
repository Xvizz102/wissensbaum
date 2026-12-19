import type { Settings } from "../types";
import { postJson } from "../store";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Единая точка вызова ИИ. Провайдер сменный:
 *  - anthropic — Claude по API-ключу;
 *  - openai    — любой OpenAI-совместимый endpoint (OpenAI, OpenRouter, Ollama, LM Studio, vLLM…);
 *  - none      — ИИ не подключён (карту можно наполнять через MCP-коннектор, см. mcp-server/).
 */
export async function complete(s: Settings, system: string, turns: ChatTurn[], maxTokens = 8000): Promise<string> {
  if (s.provider === "anthropic") {
    if (!s.anthropic.apiKey) throw new Error("Нет API-ключа Anthropic (Настройки)");
    const r = await postJson(
      "https://api.anthropic.com/v1/messages",
      {
        "x-api-key": s.anthropic.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      { model: s.anthropic.model, max_tokens: maxTokens, system, messages: turns },
    );
    if (r.status >= 300) throw new Error(`Anthropic ${r.status}: ${r.body.slice(0, 400)}`);
    const j = JSON.parse(r.body);
    return (j.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  }
  if (s.provider === "openai") {
    const base = s.openai.baseUrl.replace(/\/+$/, "");
    const headers: Record<string, string> = {};
    if (s.openai.apiKey) headers.authorization = `Bearer ${s.openai.apiKey}`;
    const r = await postJson(`${base}/chat/completions`, headers, {
      model: s.openai.model,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: system }, ...turns],
    });
    if (r.status >= 300) throw new Error(`API ${r.status}: ${r.body.slice(0, 400)}`);
    const j = JSON.parse(r.body);
    return j.choices?.[0]?.message?.content ?? "";
  }
  throw new Error("ИИ не подключён. Открой ⚙ Настройки или подключи агента через MCP.");
}

/** Достаёт JSON из ответа модели, даже если она обернула его в ```json. */
export function extractJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("Модель не вернула JSON");
  return JSON.parse(raw.slice(start, end + 1));
}
