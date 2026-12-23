// The Markdown atomd writes, as tokens: GFM, soft breaks as breaks, and
// Obsidian's additions (embeds, wiki links, ==marks==, footnotes, math).
// Comments, block ids and the front matter are not part of what shows.
import { Marked, type TokenizerExtension } from "marked";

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

export const marked = new Marked({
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


export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const attr = (s: string) => esc(s).replace(/"/g, "&quot;");
