// A note as 小红书 cards and the post's text. The cards are HTML blocks the
// panel's web view lays out on 3:4 pages (ui/xhs-page.ts): each block a
// top-level element, `data-b` its index, `data-break` when it starts a page.
// Images are `src="{{img:N}}"` (N an index of `images`), filled in by
// whoever shows or saves the cards. The note's own HTML is shown as text:
// the cards never run what a note holds.
import type { Token, Tokens } from "marked";
import { countWords, fingerprint } from "../note";
import { attr, body, esc, marked } from "../markdown";

export type XhsImageRef = { target: string; alt: string };

export type XhsRendered = {
  /** The first `# heading`, when the note starts with one. */
  title: string | null;
  /** The blocks, in order. */
  blocks: string[];
  /** Each block's fingerprint, for the scroll. */
  anchors: string[];
  images: XhsImageRef[];
  /** The note as plain text: what the post says under the pictures. */
  text: string;
  words: number;
};

type Ctx = { images: XhsImageRef[] };

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i;

function image(c: Ctx, target: string, alt: string): string {
  c.images.push({ target, alt });
  return `<img src="{{img:${c.images.length - 1}}}" alt="${attr(alt)}">`;
}

function inlines(c: Ctx, tokens: Token[] | undefined): string {
  return (tokens ?? []).map((t) => inline(c, t)).join("");
}

function inline(c: Ctx, t: Token): string {
  const x = t as Token & { tokens?: Token[]; text?: string; target?: string; tex?: string; id?: string };
  switch (t.type) {
    case "text":
      return x.tokens ? inlines(c, x.tokens) : tags(esc(x.text ?? ""));
    case "escape":
      return esc(x.text ?? "");
    case "strong":
      return `<strong>${inlines(c, x.tokens)}</strong>`;
    case "em":
      return `<em>${inlines(c, x.tokens)}</em>`;
    case "del":
      return `<del>${inlines(c, x.tokens)}</del>`;
    case "codespan":
      return `<code>${esc(x.text ?? "")}</code>`;
    case "br":
      return "<br>";
    case "link":
      return `<a>${inlines(c, x.tokens)}</a>`;
    case "image": {
      const im = t as Tokens.Image;
      return image(c, im.href, im.text);
    }
    case "embed": {
      const target = (x.target ?? "").split("|")[0].trim();
      return IMAGE_EXT.test(target) ? image(c, target, "") : esc(target);
    }
    case "wikilink": {
      const [target, label] = (x.target ?? "").split("|");
      return `<a>${esc((label ?? target.split("#")[0]).trim())}</a>`;
    }
    case "mark":
      return `<mark>${inlines(c, x.tokens)}</mark>`;
    case "imath":
      return esc(x.tex ?? "");
    case "fnref":
      return "";
    case "html":
      return esc(x.text ?? "");
    default:
      return esc(x.text ?? t.raw ?? "");
  }
}

/** `#tags` in text, in the accent. */
const tags = (html: string) => html.replace(/(^|[\s(（])(#[^\s#.,;:!?，。；：！？、)）]+)/gu, '$1<span class="tag">$2</span>');

function list(c: Ctx, l: Tokens.List): string {
  const tag = l.ordered ? "ol" : "ul";
  const start = l.ordered && typeof l.start === "number" && l.start !== 1 ? ` start="${l.start}"` : "";
  const items = l.items.map((it) => {
    const box = it.task ? (it.checked ? "☑ " : "☐ ") : "";
    const inner = it.tokens.map((t) => (t.type === "list" ? list(c, t as Tokens.List) : t.type === "text" || t.type === "paragraph" ? inlines(c, (t as Tokens.Text).tokens ?? [t]) : block(c, t))).join("");
    return `<li>${box}${inner}</li>`;
  });
  return `<${tag}${start}>${items.join("")}</${tag}>`;
}

function block(c: Ctx, t: Token): string {
  switch (t.type) {
    case "heading": {
      const h = t as Tokens.Heading;
      const d = Math.min(6, Math.max(2, h.depth));
      return `<h${d}><span class="h">${inlines(c, h.tokens)}</span></h${d}>`;
    }
    case "paragraph":
      return `<p>${inlines(c, (t as Tokens.Paragraph).tokens)}</p>`;
    case "list":
      return list(c, t as Tokens.List);
    case "blockquote": {
      const q = t as Tokens.Blockquote;
      const callout = /^\[!(\w+)\][+-]?[ \t]*(.*)/.exec(q.text);
      if (callout) {
        const [first, ...rest] = q.text.split("\n");
        const title = first.replace(/^\[!\w+\][+-]?\s*/, "") || callout[1];
        const inner = marked.lexer(rest.join("\n")).map((x) => block(c, x)).join("");
        return `<blockquote><p class="callout-title">${esc(title)}</p>${inner}</blockquote>`;
      }
      return `<blockquote>${q.tokens.map((x) => block(c, x)).join("")}</blockquote>`;
    }
    case "code":
      return `<pre><code>${esc((t as Tokens.Code).text)}</code></pre>`;
    case "bmath":
      return `<p>${esc((t as Token & { tex: string }).tex)}</p>`;
    case "table": {
      const tb = t as Tokens.Table;
      const head = `<tr>${tb.header.map((h) => `<th>${inlines(c, h.tokens)}</th>`).join("")}</tr>`;
      const rows = tb.rows.map((r) => `<tr>${r.map((d) => `<td>${inlines(c, d.tokens)}</td>`).join("")}</tr>`).join("");
      return `<table>${head}${rows}</table>`;
    }
    case "html":
      return `<p>${esc((t as Tokens.HTML).text)}</p>`;
    case "space":
    case "hr":
    case "fndef":
    case "def":
      return "";
    default:
      return t.raw ? `<p>${esc(t.raw)}</p>` : "";
  }
}

// ------------------------------------------------------------ the post's text

function plainInline(tokens: Token[] | undefined): string {
  return (tokens ?? []).map((t) => {
    const x = t as Token & { tokens?: Token[]; text?: string; target?: string; tex?: string };
    switch (t.type) {
      case "text":
        return x.tokens ? plainInline(x.tokens) : x.text ?? "";
      case "image":
      case "fnref":
      case "html":
        return "";
      case "embed":
        return IMAGE_EXT.test((x.target ?? "").split("|")[0].trim()) ? "" : (x.target ?? "");
      case "wikilink": {
        const [target, label] = (x.target ?? "").split("|");
        return (label ?? target.split("#")[0]).trim();
      }
      case "br":
        return "\n";
      case "imath":
        return x.tex ?? "";
      default:
        return x.tokens ? plainInline(x.tokens) : x.text ?? "";
    }
  }).join("");
}

function plainBlock(t: Token, depth = 0): string {
  switch (t.type) {
    case "heading":
      return plainInline((t as Tokens.Heading).tokens);
    case "paragraph":
      return plainInline((t as Tokens.Paragraph).tokens);
    case "list": {
      const l = t as Tokens.List;
      return l.items.map((it, i) => {
        const mark = it.task ? (it.checked ? "☑ " : "☐ ") : l.ordered ? `${(typeof l.start === "number" ? l.start : 1) + i}. ` : "• ";
        const inner = it.tokens.map((x) => (x.type === "list" ? `\n${plainBlock(x, depth + 1)}` : x.type === "text" ? plainInline((x as Tokens.Text).tokens ?? [x]) : plainBlock(x, depth + 1))).join("");
        return `${"  ".repeat(depth)}${mark}${inner}`;
      }).join("\n");
    }
    case "blockquote":
      return (t as Tokens.Blockquote).tokens.map((x) => plainBlock(x, depth)).filter(Boolean).join("\n").replace(/^\[!\w+\][+-]?\s*/, "");
    case "code":
      return (t as Tokens.Code).text;
    case "table": {
      const tb = t as Tokens.Table;
      return [tb.header, ...tb.rows].map((r) => r.map((d) => plainInline(d.tokens)).join(" | ")).join("\n");
    }
    case "bmath":
      return (t as Token & { tex: string }).tex;
    default:
      return "";
  }
}

/** The note `md` as cards' blocks and the post's text; a `##` starts a page
 * when `pageByH2`, a `---` always. */
export function renderXhs(md: string, pageByH2: boolean): XhsRendered {
  const c: Ctx = { images: [] };
  const tokens = marked.lexer(body(md));
  let title: string | null = null;
  const first = tokens.findIndex((t) => t.type !== "space");
  if (first >= 0 && tokens[first].type === "heading" && (tokens[first] as Tokens.Heading).depth === 1) {
    title = (tokens[first] as Tokens.Heading).text.trim();
    tokens.splice(first, 1);
  }
  const blocks: string[] = [];
  const anchors: string[] = [];
  const text: string[] = [];
  let breakNext = false;
  for (const t of tokens) {
    if (t.type === "hr") {
      breakNext = blocks.length > 0;
      continue;
    }
    const html = block(c, t);
    const plain = plainBlock(t).trim();
    if (plain) text.push(plain);
    if (!html) continue;
    const h2 = t.type === "heading" && (t as Tokens.Heading).depth <= 2;
    const brk = blocks.length > 0 && (breakNext || (pageByH2 && h2));
    breakNext = false;
    const i = blocks.length;
    blocks.push(html.replace(/^<(\w+)/, `<$1 data-b="${i}"${brk ? " data-break" : ""}`));
    anchors.push(fingerprint(html));
  }
  const all = text.join("\n\n");
  return { title, blocks, anchors, images: c.images, text: all, words: countWords(all) };
}
