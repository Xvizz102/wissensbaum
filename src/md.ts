import { marked } from "marked";
import katex from "katex";
import "katex/dist/katex.min.css";
import DOMPurify from "dompurify";

/** Текст пишут ИИ и MCP по чужим материалам: скрипты, обработчики и формы из него вырезаем. */
export const clean = (html: string) =>
  DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select"], ALLOW_DATA_ATTR: false });

/** Markdown с формулами: $…$ в строке и $$…$$ блоком (KaTeX). */
export function md(src: string | undefined, inline = false): string {
  if (!src) return "";
  const math: string[] = [];
  const keep = (tex: string, display: boolean) => {
    let html: string;
    try {
      html = katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
    } catch {
      html = tex;
    }
    math.push(html);
    return `KTXPH${math.length - 1}XPHKT`;
  };
  let s = src
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => keep(t, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => keep(t, true))
    .replace(/\\\((.+?)\\\)/g, (_, t) => keep(t, false))
    .replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, (_, pre, t) => pre + keep(t, false));
  s = (inline ? marked.parseInline(s) : marked.parse(s)) as string;
  return clean(s.replace(/KTXPH(\d+)XPHKT/g, (_, i) => math[Number(i)] ?? ""));
}
