// Markdown to the HTML WeChat's editor and its draft box keep.
//
// What they do to HTML, and what this writes because of it:
// - classes, ids, data-* and <style> are dropped (data-* even fails the
//   draft API, 45166): every style is written on its element;
// - newlines between tags show as blank lines: no newline between tags;
// - lists are rewritten (bullets lost, nested lists numbered twice): lists
//   are paragraphs with a hanging marker;
// - <pre> becomes pre-wrap and folds spaces: code is a <code> in a
//   <section>, spaces as &nbsp;, lines as <br>, scrolling sideways;
// - every <blockquote> gets WeChat's own grey bar: quotes are sections;
// - links open only inside WeChat: others become numbered notes at the end;
// - images must be WeChat's own (uploaded) or pasted ones: each is written
//   `{{img:N}}` and replaced by whoever shows, copies or publishes it.

import { Marked, type Token, type Tokens, type TokenizerExtension } from "marked";
import { CODE_THEMES, highlight } from "./highlight";
import { CODE_FONT, FONT_STACKS, type Style, tint } from "./style";

/** An image the article shows, by where it is written. */
export type ImageRef = {
  /** The link as written: a URL, a path, or a wiki target. */
  target: string;
  /** Written as `![[…]]`. */
  wiki: boolean;
  alt: string;
};

export type Warning = "math" | "mermaid" | "embed" | "html";

export type Rendered = {
  /** The article, images as `{{img:N}}` (N an index of `images`). */
  html: string;
  images: ImageRef[];
  /** The first `# heading`, when the note starts with one (left out of `html`). */
  title: string | null;
  /** What the article shows otherwise than written. */
  warnings: Warning[];
  /** Characters of text (CJK each, other words each). */
  words: number;
};

export type Labels = { links: string; notes: string };

const MP_HOST = /^https?:\/\/mp\.weixin\.qq\.com\//i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i;

// ------------------------------------------------------------ parsing

const inline = (name: string, start: (src: string) => number | undefined, re: RegExp, make: (m: RegExpExecArray, lexer: any) => Record<string, unknown>): TokenizerExtension => ({
  name,
  level: "inline",
  start,
  tokenizer(this: { lexer: any }, src: string) {
    const m = re.exec(src);
    return m ? ({ type: name, raw: m[0], ...make(m, this.lexer) } as any) : undefined;
  },
});

const at = (needle: string) => (src: string) => {
  const i = src.indexOf(needle);
  return i < 0 ? undefined : i;
};

/** Where a block starting `needle` may start: at a line's start only (a
 * block's start cuts the paragraph before it). */
const lineStart = (needle: string) => (src: string) => {
  if (src.startsWith(needle)) return 0;
  const i = src.indexOf(`\n${needle}`);
  return i < 0 ? undefined : i + 1;
};

const marked = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    inline("embed", at("![["), /^!\[\[([^\]\n]+)\]\]/, (m) => ({ target: m[1] })),
    inline("wikilink", at("[["), /^\[\[([^\]\n]+)\]\]/, (m) => ({ target: m[1] })),
    inline("mark", at("=="), /^==(?=\S)([^=\n]*?\S)==/, (m, lexer) => ({ tokens: lexer.inlineTokens(m[1]) })),
    inline("fnref", at("[^"), /^\[\^([^\]\s]+)\](?!:)/, (m) => ({ id: m[1] })),
    inline("imath", at("$"), /^\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/, (m) => ({ tex: m[1] })),
    {
      name: "bmath",
      level: "block",
      start: lineStart("$$"),
      tokenizer(src: string) {
        const m = /^\$\$\s*\n?([\s\S]+?)\n?\$\$[^\n]*(?:\n|$)/.exec(src);
        return m ? ({ type: "bmath", raw: m[0], tex: m[1].trim() } as any) : undefined;
      },
    },
    {
      name: "fndef",
      level: "block",
      start: lineStart("[^"),
      tokenizer(this: { lexer: any }, src: string) {
        const m = /^\[\^([^\]\s]+)\]:[ \t]*((?:[^\n]*)(?:\n(?: {2,}|\t)[^\n]*)*)(?:\n|$)/.exec(src);
        return m ? ({ type: "fndef", raw: m[0], id: m[1], tokens: this.lexer.inlineTokens(m[2].replace(/\n\s+/g, " ")) } as any) : undefined;
      },
    },
  ],
});

/** `md` without its front matter, comments and block ids. */
export function body(md: string): string {
  return md
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "")
    .replace(/%%[\s\S]*?%%/g, "")
    .replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/gm, "")
    .replace(/^\^[A-Za-z0-9-]+[ \t]*$/gm, "");
}

// ------------------------------------------------------------ writing

type Ctx = {
  s: Style;
  text: string;
  images: ImageRef[];
  links: { text: string; url: string }[];
  notes: Map<string, number>;
  defs: Map<string, Token[]>;
  warnings: Set<Warning>;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const attr = (s: string) => esc(s).replace(/"/g, "&quot;");
const css = (o: Record<string, string | number | null | undefined | false>) =>
  Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== "")
    // Inside style="…": a font's quotes are single.
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${String(v).replace(/"/g, "'")}`)
    .join(";");
const px = (n: number) => `${Math.round(n)}px`;

/** The base of every run of text, written on each (WeChat measures text by its own element). */
function textCss(c: Ctx, size = c.s.size, more: Record<string, string | number | null | false | undefined> = {}) {
  return css({
    fontSize: px(size),
    lineHeight: c.s.lineHeight,
    color: c.text,
    letterSpacing: c.s.font === "mono" ? null : "0.05em",
    ...more,
  });
}

const gapOf = (c: Ctx) => c.s.size * 1.5 * c.s.gap;

// Each theme's headings, quote boxes and bold.
function heading(c: Ctx, depth: number, inner: string): string {
  const { s } = c;
  const g = gapOf(c);
  const t = s.theme;
  const size = [0, 1.35, 1.2, 1.1, 1, 1, 1][depth] * s.size;
  const base = { fontSize: px(size), lineHeight: 1.5, fontWeight: "bold", letterSpacing: "0.05em", color: c.text };
  let style: Record<string, string | number>;
  if (t === "classic") {
    style = [
      {},
      { ...base, display: "table", margin: `${px(g * 2)} auto ${px(g)}`, padding: "0 1em 6px", borderBottom: `2px solid ${s.color}`, textAlign: "center" },
      { ...base, display: "table", margin: `${px(g * 2.4)} auto ${px(g * 1.2)}`, padding: "2px 0.6em", background: s.color, color: "#ffffff", borderRadius: "4px", textAlign: "center" }, // atomd-allow-color
      { ...base, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, paddingLeft: "10px", borderLeft: `4px solid ${s.color}` },
      { ...base, margin: `${px(g * 1.4)} 0 ${px(g * 0.6)}`, color: s.color },
    ][Math.min(depth, 4)];
  } else if (t === "simple") {
    style = [
      {},
      { ...base, margin: `${px(g * 2)} 0 ${px(g)}` },
      { ...base, margin: `${px(g * 1.8)} 0 ${px(g * 0.8)}`, color: s.color },
      { ...base, margin: `${px(g * 1.4)} 0 ${px(g * 0.6)}` },
      { ...base, margin: `${px(g * 1.2)} 0 ${px(g * 0.5)}`, color: "#666666" }, // atomd-allow-color
    ][Math.min(depth, 4)];
  } else {
    style = [
      {},
      { ...base, fontWeight: 600, letterSpacing: "0.15em", color: s.color, textAlign: "center", margin: `${px(g * 2)} 0 ${px(g * 1.2)}`, paddingBottom: "8px", borderBottom: `1px solid ${tint(s.color, 0.35)}` },
      { ...base, fontWeight: 600, display: "table", margin: `${px(g * 2.2)} auto ${px(g * 1.1)}`, padding: "4px 1em", color: s.color, borderTop: `1px solid ${s.color}`, borderBottom: `1px solid ${s.color}`, textAlign: "center" },
      { ...base, fontWeight: 600, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, color: s.color },
      { ...base, fontWeight: 600, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: "#555555" }, // atomd-allow-color
    ][Math.min(depth, 4)];
  }
  return `<h${depth} style="${css(style)}">${inner}</h${depth}>`;
}

function boxCss(c: Ctx, accent = c.s.color): string {
  const g = gapOf(c);
  const t = c.s.theme;
  if (t === "simple") return css({ margin: `0 0 ${px(g)}`, padding: "2px 0 2px 14px", borderLeft: "3px solid #dddddd" });
  if (t === "elegant") return css({ margin: `0 0 ${px(g)}`, padding: "14px 18px", background: tint(accent, 0.05), borderLeft: `3px solid ${tint(accent, 0.5)}`, borderRadius: "8px" });
  return css({ margin: `0 0 ${px(g)}`, padding: "12px 16px", background: tint(accent, 0.06), borderLeft: `4px solid ${accent}`, borderRadius: "6px" });
}

const CALLOUTS: Record<string, { icon: string; color?: string }> = {
  note: { icon: "📝" }, info: { icon: "ℹ️" }, tip: { icon: "💡", color: "#009874" }, hint: { icon: "💡", color: "#009874" }, // atomd-allow-color
  important: { icon: "📌" }, success: { icon: "✅", color: "#2e9e44" }, check: { icon: "✅", color: "#2e9e44" }, done: { icon: "✅", color: "#2e9e44" }, // atomd-allow-color
  question: { icon: "❓", color: "#d89c00" }, help: { icon: "❓", color: "#d89c00" }, faq: { icon: "❓", color: "#d89c00" }, // atomd-allow-color
  warning: { icon: "⚠️", color: "#e8710a" }, caution: { icon: "⚠️", color: "#e8710a" }, attention: { icon: "⚠️", color: "#e8710a" }, // atomd-allow-color
  danger: { icon: "❗", color: "#d93025" }, error: { icon: "❗", color: "#d93025" }, failure: { icon: "❌", color: "#d93025" }, bug: { icon: "🐞", color: "#d93025" }, // atomd-allow-color
  example: { icon: "📋" }, quote: { icon: "💬", color: "#777777" }, cite: { icon: "💬", color: "#777777" }, // atomd-allow-color
  abstract: { icon: "📋" }, summary: { icon: "📋" }, tldr: { icon: "📋" }, todo: { icon: "☑️" },
};

function inlines(c: Ctx, tokens: Token[] | undefined): string {
  return (tokens ?? []).map((t) => inlineToken(c, t)).join("");
}

function inlineToken(c: Ctx, t: Token): string {
  const s = c.s;
  switch (t.type) {
    case "text":
      return "tokens" in t && t.tokens?.length ? inlines(c, t.tokens) : esc((t as Tokens.Text).text);
    case "escape":
      return esc((t as Tokens.Escape).text);
    case "strong": {
      const color = s.theme === "simple" ? c.text : s.color;
      return `<strong style="${css({ fontWeight: "bold", color })}">${inlines(c, (t as Tokens.Strong).tokens)}</strong>`;
    }
    case "em":
      return `<em style="font-style:italic">${inlines(c, (t as Tokens.Em).tokens)}</em>`;
    case "del":
      return `<del style="color:#999999">${inlines(c, (t as Tokens.Del).tokens)}</del>`;
    case "codespan":
      return `<code style="${css({ fontFamily: CODE_FONT, fontSize: "0.88em", color: s.color, background: tint(s.color, 0.08), padding: "2px 4px", borderRadius: "4px", wordBreak: "break-all" })}">${esc((t as Tokens.Codespan).text)}</code>`; // atomd-allow-font
    case "br":
      return "<br>";
    case "mark":
      return `<span style="${css({ background: tint(s.color, 0.18), padding: "0 2px", borderRadius: "2px" })}">${inlines(c, (t as any).tokens)}</span>`;
    case "link":
      return link(c, t as Tokens.Link);
    case "image": {
      const img = t as Tokens.Image;
      return image(c, img.href, img.text, false, false);
    }
    case "embed": {
      const target = (t as any).target as string;
      const [file] = target.split("|");
      if (IMAGE_EXT.test(file.split("#")[0])) return image(c, target, "", true, false);
      c.warnings.add("embed");
      return `<span style="color:#888888">${esc(file)}</span>`;
    }
    case "wikilink": {
      const [file, alias] = ((t as any).target as string).split("|");
      return esc(alias ?? file.split("#")[0].split("/").pop() ?? file);
    }
    case "fnref": {
      const id = (t as any).id as string;
      if (!c.notes.has(id)) c.notes.set(id, c.notes.size + 1);
      return `<sup style="${css({ color: s.color, fontSize: "0.75em", lineHeight: 0 })}">[${c.notes.get(id)}]</sup>`;
    }
    case "imath":
      c.warnings.add("math");
      return `<span style="${css({ fontFamily: `"Times New Roman", serif`, fontStyle: "italic" })}">${esc((t as any).tex)}</span>`; // atomd-allow-font
    case "html":
      return clean((t as Tokens.HTML).text, c);
    default:
      return "raw" in t ? esc(String((t as any).raw)) : "";
  }
}

function link(c: Ctx, t: Tokens.Link): string {
  const s = c.s;
  const inner = inlines(c, t.tokens);
  const color = s.theme === "simple" ? "#576b95" : s.color; // atomd-allow-color
  if (MP_HOST.test(t.href)) {
    return `<a href="${attr(t.href)}" style="${css({ color, textDecoration: "none", borderBottom: `1px solid ${tint(color, 0.5)}` })}">${inner}</a>`;
  }
  if (!/^https?:\/\//i.test(t.href)) return inner;
  const plain = t.text.trim();
  if (!s.linkNotes || plain === t.href || plain === t.href.replace(/^https?:\/\//, "")) {
    return `<span style="${css({ color, wordBreak: "break-all" })}">${inner}</span>`;
  }
  let n = c.links.findIndex((l) => l.url === t.href) + 1;
  if (!n) {
    c.links.push({ text: plain, url: t.href });
    n = c.links.length;
  }
  return `<span style="color:${color}">${inner}</span><sup style="${css({ color, fontSize: "0.75em", lineHeight: 0 })}">[${n}]</sup>`;
}

/** An image, `{{img:N}}` for its source; `block`: alone on its line, with a caption. */
function image(c: Ctx, target: string, alt: string, wiki: boolean, block: boolean): string {
  let width: string | null = null;
  let src = target;
  if (wiki) {
    const [file, size] = target.split("|");
    src = file.trim();
    const m = size ? /^\s*(\d+)(?:x\d+)?\s*$/.exec(size) : null;
    if (m) width = `${m[1]}px`;
  } else {
    const m = /\|\s*(\d+)(?:x\d+)?\s*$/.exec(alt);
    if (m) {
      width = `${m[1]}px`;
      alt = alt.slice(0, m.index).trim();
    }
  }
  const n = c.images.push({ target: src, wiki, alt }) - 1;
  const imgCss = block
    ? css({ display: "block", margin: "0 auto", maxWidth: "100%", width, height: "auto", borderRadius: "4px" })
    : css({ display: "inline-block", maxWidth: "100%", width, height: "auto", verticalAlign: "middle" });
  const img = `<img src="{{img:${n}}}" alt="${attr(alt)}" style="${imgCss}">`;
  if (!block) return img;
  const caption = c.s.captions && alt && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(alt) && !/^(pasted )?image/i.test(alt)
    ? `<figcaption style="${css({ marginTop: "0.6em", fontSize: px(c.s.size - 3), lineHeight: 1.5, color: "#888888", textAlign: "center" })}">${esc(alt)}</figcaption>` // atomd-allow-color
    : "";
  return `<figure style="${css({ margin: `0 0 ${px(gapOf(c))}`, textAlign: "center" })}">${img}${caption}</figure>`;
}

/** Raw HTML from the note, without scripts, styles sheets, handlers, classes and ids. */
function clean(html: string, c: Ctx): string {
  c.warnings.add("html");
  return html
    .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|link|meta)\b[^>]*>/gi, "")
    .replace(/\s(on\w+|class|id|data-[\w-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\n+/g, " ");
}

function paragraph(c: Ctx, tokens: Token[]): string {
  const meaningful = tokens.filter((t) => !(t.type === "br" || (t.type === "text" && !(t as Tokens.Text).text.trim())));
  if (meaningful.length && meaningful.every((t) => t.type === "image" || (t.type === "embed" && IMAGE_EXT.test(((t as any).target as string).split("|")[0])))) {
    return meaningful
      .map((t) => (t.type === "image" ? image(c, (t as Tokens.Image).href, (t as Tokens.Image).text, false, true) : image(c, (t as any).target, "", true, true)))
      .join("");
  }
  const g = gapOf(c);
  const style = textCss(c, c.s.size, {
    margin: `0 0 ${px(g)}`,
    textAlign: c.s.justify ? "justify" : null,
    textIndent: c.s.indent ? "2em" : null,
  });
  return `<p style="${style}">${inlines(c, tokens)}</p>`;
}

function code(c: Ctx, t: Tokens.Code): string {
  const lang = (t.lang ?? "").trim();
  if (/^mermaid\b/i.test(lang)) c.warnings.add("mermaid");
  const palette = CODE_THEMES[c.s.codeTheme];
  const dots = c.s.macDots
    ? `<section style="${css({ padding: "10px 14px 0", lineHeight: 0 })}"><svg xmlns="http://www.w3.org/2000/svg" width="45" height="13" viewBox="0 0 450 130"><ellipse cx="50" cy="65" rx="50" ry="52" fill="#ed6c60"/><ellipse cx="225" cy="65" rx="50" ry="52" fill="#f7c151"/><ellipse cx="400" cy="65" rx="50" ry="52" fill="#64c856"/></svg></section>` // atomd-allow-color
    : "";
  const lines = highlight(t.text, lang, c.s.codeTheme);
  const box = css({ margin: `0 0 ${px(gapOf(c))}`, background: palette.bg, borderRadius: "8px", overflow: "hidden" });
  const scroller = css({ overflowX: "auto", padding: c.s.macDots ? "10px 14px 14px" : "14px" });
  const codeCss = css({
    display: "block", whiteSpace: "nowrap", fontFamily: CODE_FONT, fontSize: "13px", lineHeight: 1.75, // atomd-allow-font
    color: palette.text, background: "none", letterSpacing: 0,
  });
  return `<section style="${box}">${dots}<section style="${scroller}"><code style="${codeCss}">${lines}</code></section></section>`;
}

function list(c: Ctx, t: Tokens.List, level: number): string {
  const start = typeof t.start === "number" ? t.start : 1;
  const widest = String(start + t.items.length - 1).length;
  const w = t.ordered ? 0.6 * widest + 0.8 : 1.2;
  const g = gapOf(c);
  return t.items
    .map((item, i) => {
      let marker: string;
      if (item.task) marker = item.checked ? "☑" : "☐";
      else if (t.ordered) marker = `${start + i}.`;
      else marker = ["•", "◦", "▪"][level % 3];
      const [first, ...rest] = item.tokens;
      const lead = first && (first.type === "text" || first.type === "paragraph")
        ? inlines(c, (first as Tokens.Text).tokens ?? [{ type: "text", raw: (first as Tokens.Text).text, text: (first as Tokens.Text).text } as Token])
        : "";
      const after = (lead ? rest : item.tokens)
        .map((b) => (b.type === "list" ? list(c, b as Tokens.List, level + 1) : block(c, b, level)))
        .join("");
      const markerCss = css({ display: "inline-block", width: `${w}em`, textIndent: 0, color: t.ordered ? c.s.color : c.s.color, fontWeight: t.ordered ? "bold" : null });
      const row = `<section style="${textCss(c, c.s.size, { margin: `0 0 ${px(g * 0.35)}`, paddingLeft: `${w}em`, textIndent: `-${w}em`, textAlign: c.s.justify ? "justify" : null })}"><span style="${markerCss}">${marker}</span>${lead}</section>`;
      const children = after ? `<section style="${css({ paddingLeft: `${w}em` })}">${after}</section>` : "";
      return row + children;
    })
    .join("") + (level === 0 ? `<section style="${css({ height: px(g * 0.65), lineHeight: 0, fontSize: 0 })}">&nbsp;</section>` : "");
}

function table(c: Ctx, t: Tokens.Table): string {
  const cols = t.header.length;
  const cell = (tag: "th" | "td", inner: string, align: string | null, zebra: boolean) =>
    `<${tag} style="${css({
      padding: "6px 10px", border: "1px solid #e3e3e3", textAlign: align ?? "left", verticalAlign: "top",
      fontSize: px(c.s.size - 2), lineHeight: 1.6, color: c.text,
      background: tag === "th" ? tint(c.s.color, 0.08) : zebra ? "#fafafa" : null, fontWeight: tag === "th" ? "bold" : null, // atomd-allow-color
    })}">${inner}</${tag}>`;
  const head = `<tr>${t.header.map((h, i) => cell("th", inlines(c, h.tokens), t.align[i], false)).join("")}</tr>`;
  const rows = t.rows.map((r, ri) => `<tr>${r.map((d, i) => cell("td", inlines(c, d.tokens), t.align[i], ri % 2 === 1)).join("")}</tr>`).join("");
  const tableCss = css({ borderCollapse: "collapse", width: "100%", minWidth: cols > 4 ? px(cols * 96) : null });
  return `<section style="${css({ margin: `0 0 ${px(gapOf(c))}`, overflowX: "auto" })}"><table style="${tableCss}"><thead>${head}</thead><tbody>${rows}</tbody></table></section>`;
}

function blockquote(c: Ctx, t: Tokens.Blockquote, level: number): string {
  const m = /^\[!([\w-]+)\]([+-])?[ \t]*([^\n]*)(?:\n|$)/.exec(t.text);
  const inner = (tokens: Token[]) => trimLastGap(tokens.map((b) => block(c, b, level)).join(""));
  if (!m) return `<section style="${boxCss(c)}">${inner(t.tokens)}</section>`;
  const kind = m[1].toLowerCase();
  const look = CALLOUTS[kind] ?? { icon: "📌" };
  const accent = look.color ?? c.s.color;
  const title = m[3].trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
  const rest = t.text.slice(m[0].length);
  const titleTokens = (marked.lexer(title).find((x) => x.type === "paragraph") as Tokens.Paragraph | undefined)?.tokens;
  const head = `<p style="${textCss(c, c.s.size, { margin: rest.trim() ? `0 0 ${px(gapOf(c) * 0.5)}` : 0, fontWeight: "bold", color: accent })}">${look.icon} ${inlines(c, titleTokens)}</p>`;
  const tokens = rest.trim() ? marked.lexer(rest) : [];
  collectDefs(c, tokens);
  return `<section style="${boxCss(c, accent)}">${head}${inner(tokens)}</section>`;
}

/** `html` with no space under its last block: a box's own padding ends it. */
function trimLastGap(html: string): string {
  const i = html.lastIndexOf("margin:0 0 ");
  if (i < 0) return html;
  return html.slice(0, i) + html.slice(i).replace(/^margin:0 0 \d+px/, "margin:0");
}

function block(c: Ctx, t: Token, level = 0): string {
  switch (t.type) {
    case "space":
    case "def":
    case "fndef":
      return "";
    case "heading":
      return heading(c, (t as Tokens.Heading).depth, inlines(c, (t as Tokens.Heading).tokens));
    case "paragraph":
      return paragraph(c, (t as Tokens.Paragraph).tokens);
    case "text":
      return paragraph(c, (t as Tokens.Text).tokens ?? [{ type: "text", raw: (t as Tokens.Text).text, text: (t as Tokens.Text).text } as Token]);
    case "code":
      return code(c, t as Tokens.Code);
    case "blockquote":
      return blockquote(c, t as Tokens.Blockquote, level);
    case "list":
      return list(c, t as Tokens.List, level);
    case "table":
      return table(c, t as Tokens.Table);
    case "hr":
      return `<hr style="${css({ margin: `${px(gapOf(c) * 1.5)} 0`, border: 0, borderTop: `1px solid ${c.s.theme === "simple" ? "#e5e5e5" : tint(c.s.color, 0.3)}`, height: 0 })}">`; // atomd-allow-color
    case "html":
      return clean((t as Tokens.HTML).text, c);
    case "bmath":
      c.warnings.add("math");
      return `<section style="${css({ margin: `0 0 ${px(gapOf(c))}`, textAlign: "center", overflowX: "auto", fontFamily: `"Times New Roman", serif`, fontStyle: "italic", fontSize: px(c.s.size), color: c.text })}">${esc((t as any).tex).replace(/\n/g, "<br>")}</section>`; // atomd-allow-font
    default:
      return "";
  }
}

function collectDefs(c: Ctx, tokens: Token[]) {
  for (const t of tokens) if (t.type === "fndef") c.defs.set((t as any).id, (t as any).tokens);
}

/** The links and notes at the end, numbered as in the text. */
function endnotes(c: Ctx, labels: Labels): string {
  const small = (inner: string) => `<p style="${css({ margin: "0 0 4px", fontSize: px(c.s.size - 3), lineHeight: 1.6, color: "#888888", wordBreak: "break-all" })}">${inner}</p>`; // atomd-allow-color
  const title = (text: string) => `<p style="${css({ margin: "0 0 8px", fontSize: px(c.s.size - 2), lineHeight: 1.6, fontWeight: "bold", color: c.text })}">${esc(text)}</p>`;
  const wrap = css({ margin: `${px(gapOf(c) * 1.5)} 0 0`, paddingTop: px(gapOf(c) * 0.75), borderTop: "1px solid #eeeeee" });
  let out = "";
  const notes = [...c.notes].filter(([id]) => c.defs.has(id));
  if (notes.length) {
    out += `<section style="${wrap}">${title(labels.notes)}${notes.map(([id, n]) => small(`[${n}] ${inlines(c, c.defs.get(id))}`)).join("")}</section>`;
  }
  if (c.links.length) {
    out += `<section style="${wrap}">${title(labels.links)}${c.links.map((l, i) => small(`[${i + 1}] ${esc(l.text)}: <span style="font-style:italic">${esc(l.url)}</span>`)).join("")}</section>`;
  }
  return out;
}

/** Characters of text: each CJK character, and each other word. */
export function countWords(text: string): number {
  const cjk = text.match(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g)?.length ?? 0;
  const words = text.replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[A-Za-z0-9][\w'-]*/g)?.length ?? 0;
  return cjk + words;
}

/** The note `md` as a WeChat article in style `s`. */
export function render(md: string, s: Style, labels: Labels): Rendered {
  const c: Ctx = {
    s,
    text: s.theme === "simple" ? "#333333" : "#3f3f3f", // atomd-allow-color
    images: [],
    links: [],
    notes: new Map(),
    defs: new Map(),
    warnings: new Set(),
  };
  const tokens = marked.lexer(body(md));
  collectDefs(c, tokens);
  let title: string | null = null;
  const first = tokens.findIndex((t) => t.type !== "space");
  if (first >= 0 && tokens[first].type === "heading" && (tokens[first] as Tokens.Heading).depth === 1) {
    title = (tokens[first] as Tokens.Heading).text.trim();
    tokens.splice(first, 1);
  }
  const inner = tokens.map((t) => block(c, t)).join("") + endnotes(c, labels);
  const root = css({
    fontFamily: FONT_STACKS[s.font], fontSize: px(s.size), lineHeight: s.lineHeight, color: c.text, // atomd-allow-font
    wordBreak: "break-word", overflowWrap: "break-word", textAlign: s.justify ? "justify" : "left",
  });
  const text = body(md).replace(/```[\s\S]*?```/g, "").replace(/[#>*_`~\-[\]()!|=]/g, " ");
  return {
    html: `<section style="${root}">${inner}</section>`,
    images: c.images,
    title,
    warnings: [...c.warnings],
    words: countWords(text),
  };
}

/** The tokens of `md`, for tests. */
export const lex = (md: string) => marked.lexer(md);
