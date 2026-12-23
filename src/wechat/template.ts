// Theme templates: a style sheet (an mdnice or doocs/md theme, or one of
// the user's own) written onto the article's elements, since WeChat keeps
// no style sheet, only each element's `style`. The renderer marks what each
// element stands for (`data-r`: a section that is a quote is a
// `blockquote`; `data-c`: a heading's `content` span, as mdnice draws
// them); a rule's selector is matched against those, its declarations win
// over the renderer's, and `::before`/`::after` become spans of their own.
// The marks are taken out after: WeChat refuses `data-*`.

/** One part of a selector: a tag (or what an element stands for) and classes. */
type Compound = { tag: string | null; classes: string[] };

type Rule = {
  /** Outermost first; the last matches the element itself. */
  chain: Compound[];
  pseudo: "before" | "after" | null;
  decls: [string, string][];
  specificity: number;
  order: number;
};

export type Template = {
  /** Rules for the article's own box (`#nice`, `#output`, `body`…). */
  root: [string, string][];
  rules: Rule[];
  /** Rules or declarations left out: WeChat can't do them (`:hover`,
   * `@media`, `position: fixed`…) or they match nothing written here. */
  skipped: number;
};

/** The colors that stand out in `css` (no greys), the first three: what a
 * theme looks like, at a glance. */
export function paletteOf(css: string): string[] {
  const out: string[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
    const hex = `#${h.toLowerCase()}`;
    if (!out.includes(hex)) out.push(hex);
    if (out.length === 3) break;
  }
  return out;
}

// What the article's box is called in the themes people share: mdnice's
// `#nice`, doocs/md's `#output`, Typora's `#write`, GitHub's
// `.markdown-body`, WeChat's own `#js_content` and `.rich_media_content`.
const ROOTS = new Set(["#nice", "#output", "#write", ".markdown-body", "#js_content", ".rich_media_content", "body", "html", ":root", "section#nice"]);
// Declarations WeChat drops or that break its editor.
const DROPPED = /^(position|z-index|transition|animation|cursor|pointer-events|user-select)$|^-(webkit|moz|ms)-(transition|animation)/;

/** The CSS of a theme file: a `.css` as it is, a note's ```css blocks. */
export function cssOf(path: string, text: string): string {
  if (!/\.(md|markdown)$/i.test(path)) return text;
  return [...text.matchAll(/^(`{3,}|~{3,})[ \t]*css\b[^\n]*\n([\s\S]*?)^\1[ \t]*$/gim)].map((m) => m[2]).join("\n");
}

/** Splits `s` at `sep`, not inside brackets or quotes. */
function split(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

function compound(text: string): Compound | null {
  const m = /^([a-z][a-z0-9-]*|\*)?((?:\.[\w-]+)*)$/i.exec(text);
  if (!m) return null;
  return { tag: m[1] && m[1] !== "*" ? m[1].toLowerCase() : null, classes: m[2] ? m[2].split(".").filter(Boolean) : [] };
}

/** A selector as a chain, or null when it uses what can't be written onto
 * elements (`:hover`, `:nth-child`, `+`, attributes). */
function selector(text: string): { chain: Compound[]; pseudo: Rule["pseudo"]; root: boolean } | null {
  let parts = text.trim().replace(/\s*>\s*/g, " ").split(/\s+/).filter(Boolean);
  let pseudo: Rule["pseudo"] = null;
  const last = parts.at(-1) ?? "";
  const p = /::?(before|after)$/i.exec(last);
  if (p) {
    pseudo = p[1].toLowerCase() as "before" | "after";
    parts[parts.length - 1] = last.slice(0, p.index) || "*";
  }
  while (parts.length && ROOTS.has(parts[0].toLowerCase())) parts = parts.slice(1);
  if (!parts.length) return pseudo ? null : { chain: [], pseudo: null, root: true };
  const chain: Compound[] = [];
  for (const part of parts) {
    if (/[+~:[#]/.test(part)) return null;
    const c = compound(part);
    if (!c) return null;
    chain.push(c);
  }
  return { chain, pseudo, root: false };
}

const specificityOf = (chain: Compound[]) => chain.reduce((n, c) => n + c.classes.length * 10 + (c.tag ? 1 : 0), 0);

/** Parses a theme's CSS. */
export function parseTemplate(source: string): Template {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const t: Template = { root: [], rules: [], skipped: 0 };
  const vars = new Map<string, string>();
  const blocks: { sel: string; body: string }[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const sel = css.slice(i, open).trim();
    // The block's end, nested ones (an `@media`'s rules) inside it.
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    i = j;
    if (sel.startsWith("@")) {
      t.skipped++;
      continue;
    }
    blocks.push({ sel, body });
  }
  // Custom properties first: a rule may use one set further down.
  const declsOf = (body: string) =>
    split(body, ";")
      .map((d) => {
        const k = d.indexOf(":");
        return k < 0 ? null : ([d.slice(0, k).trim().toLowerCase(), d.slice(k + 1).replace(/!important/i, "").trim()] as [string, string]);
      })
      .filter((d): d is [string, string] => !!d && !!d[0] && !!d[1]);
  for (const b of blocks) for (const [k, v] of declsOf(b.body)) if (k.startsWith("--")) vars.set(k, v);
  const resolve = (v: string, depth = 0): string =>
    depth > 8 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name: string, fallback?: string) => resolve(vars.get(name) ?? fallback?.trim() ?? "", depth + 1));
  let order = 0;
  for (const b of blocks) {
    const decls: [string, string][] = [];
    let content: string | null = null;
    for (const [k, v] of declsOf(b.body)) {
      if (k.startsWith("--")) continue;
      const value = resolve(v).replace(/"/g, "'");
      if (k === "content") content = value;
      else if (DROPPED.test(k)) t.skipped++;
      else decls.push([k, value]);
    }
    for (const sel of split(b.sel, ",")) {
      const s = selector(sel);
      if (!s) {
        t.skipped++;
        continue;
      }
      if (s.root) {
        t.root.push(...decls);
        continue;
      }
      const own = s.pseudo ? ([["content", content ?? "''"], ...decls] as [string, string][]) : decls;
      if (s.pseudo && (content === null || content === "none" || content === "normal")) continue;
      t.rules.push({ chain: s.chain, pseudo: s.pseudo, decls: own, specificity: specificityOf(s.chain), order: order++ });
    }
  }
  return t;
}

// ------------------------------------------------------------ the article as a tree

type El = { tag: string; attrs: string; children: Node[]; role: string; classes: string[]; style: Map<string, string> };
type Node = El | string;

const VOID = new Set(["img", "br", "hr", "input", "col", "wbr"]);

function styleMap(attrs: string): Map<string, string> {
  const m = /\sstyle="([^"]*)"/.exec(attrs);
  const out = new Map<string, string>();
  if (!m) return out;
  for (const d of m[1].split(";")) {
    const k = d.indexOf(":");
    if (k > 0) out.set(d.slice(0, k).trim().toLowerCase(), d.slice(k + 1).trim());
  }
  return out;
}

/** The renderer's HTML (well formed, quoted attributes) as a tree. */
function parse(html: string): Node[] {
  const root: El = { tag: "", attrs: "", children: [], role: "", classes: [], style: new Map() };
  const stack: El[] = [root];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) {
      top.children.push(m[5]);
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      // Closes the nearest of its kind.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === tag) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const attrs = m[3] ?? "";
    const role = /\sdata-r="([^"]*)"/.exec(attrs)?.[1] ?? tag;
    const classes = (/\sdata-c="([^"]*)"/.exec(attrs)?.[1] ?? "").split(/\s+/).filter(Boolean);
    const el: El = { tag, attrs: attrs.replace(/\s(style|data-r|data-c)="[^"]*"/g, ""), children: [], role, classes, style: styleMap(attrs) };
    top.children.push(el);
    if (!m[4] && !VOID.has(tag)) stack.push(el);
  }
  return root.children;
}

const css = (m: Map<string, string>) => [...m].map(([k, v]) => `${k}:${v}`).join(";");

function serialize(nodes: Node[]): string {
  let out = "";
  for (const n of nodes) {
    if (typeof n === "string") {
      out += n;
      continue;
    }
    // A heading's empty prefix or suffix the theme gave nothing.
    if (n.tag === "span" && !n.style.size && !n.children.length && (n.classes.includes("prefix") || n.classes.includes("suffix"))) continue;
    const style = n.style.size ? ` style="${css(n.style)}"` : "";
    if (VOID.has(n.tag)) out += `<${n.tag}${n.attrs}${style}>`;
    else if (["svg", "path", "ellipse", "circle", "rect"].includes(n.tag) && !n.children.length && n.tag !== "svg") out += `<${n.tag}${n.attrs}${style}/>`;
    else out += `<${n.tag}${n.attrs}${style}>${serialize(n.children)}</${n.tag}>`;
  }
  return out;
}

const fits = (c: Compound, e: El) => (!c.tag || c.tag === e.role || c.tag === e.tag) && c.classes.every((k) => e.classes.includes(k));

/** Whether `chain` matches `e` with `above` its ancestors (nearest last). */
function matches(chain: Compound[], e: El, above: El[]): boolean {
  if (!fits(chain[chain.length - 1], e)) return false;
  let k = above.length - 1;
  for (let i = chain.length - 2; i >= 0; i--) {
    while (k >= 0 && !fits(chain[i], above[k])) k--;
    if (k < 0) return false;
    k--;
  }
  return true;
}

/** A pseudo-element's `content` as text. */
function contentText(v: string): string {
  const parts = [...v.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1"),
  );
  return parts.join("").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function apply(nodes: Node[], rules: Rule[], above: El[]) {
  for (const n of nodes) {
    if (typeof n === "string") continue;
    const hit = rules.filter((r) => matches(r.chain, n, above)).sort((a, b) => a.specificity - b.specificity || a.order - b.order);
    const before: Map<string, string> = new Map();
    const after: Map<string, string> = new Map();
    for (const r of hit) {
      const into = r.pseudo === "before" ? before : r.pseudo === "after" ? after : n.style;
      for (const [k, v] of r.decls) into.set(k, v);
    }
    above.push(n);
    apply(n.children, rules, above);
    above.pop();
    if (VOID.has(n.tag)) continue;
    const pseudo = (m: Map<string, string>): El => {
      const text = contentText(m.get("content") ?? "");
      m.delete("content");
      return { tag: "span", attrs: "", children: text ? [text] : [], role: "span", classes: [], style: m };
    };
    if (before.size) n.children.unshift(pseudo(before));
    if (after.size) n.children.push(pseudo(after));
  }
}

/** Writes `t` onto `html`, one of the article's blocks, and takes the
 * renderer's marks out. */
export function applyTemplate(html: string, t: Template | null): string {
  if (!t) return strip(html);
  const nodes = parse(html);
  apply(nodes, t.rules, []);
  return serialize(nodes);
}

/** The root box's style with the theme's own over it. */
export function rootStyle(base: string, t: Template | null): string {
  if (!t || !t.root.length) return base;
  const m = styleMap(` style="${base}"`);
  for (const [k, v] of t.root) m.set(k, v);
  return css(m);
}

/** `html` without the renderer's marks. */
export const strip = (html: string) => html.replace(/\sdata-[rc]="[^"]*"/g, "");
