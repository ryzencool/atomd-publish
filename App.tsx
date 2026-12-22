// WeChat articles: the open note as WeChat shows it, copied for its editor
// or sent to the account's draft box. This background follows the open
// note and renders it; the panel (panels/Wechat.tsx) shows, copies and
// asks to publish.
import { host } from "nsh";
import { call, commands, editor, panel, serve, settings, t, vault } from "atomd";
// Ships manifest.json, the icon, the translations and the panel in the package.
import "./atomd/assets";
import { type ImageRef, type Warning, fingerprint, render } from "./src/render";
import { DEFAULT_STYLE, type Style, THEMES, type ThemeId, readStyle } from "./src/style";
import { type Template, cssOf, paletteOf, parseTemplate } from "./src/template";
import { GONE, LIMITS, Wechat, WechatError } from "./src/wechat";

/** Where an image comes from, once resolved. */
export type Source =
  | { kind: "file"; path: string; alt: string }
  | { kind: "url"; url: string; alt: string }
  | { kind: "missing"; target: string; alt: string };

/** What the panel draws: the open note as an article. */
export type Article = {
  path: string;
  html: string;
  images: Source[];
  title: string;
  author: string;
  digest: string;
  source: string;
  cover: string | null;
  /** The cover is the article's first image, as no `cover` property picks one. */
  coverAuto: boolean;
  /** The draft it was sent to, when it was. */
  draft: string | null;
  warnings: Warning[];
  words: number;
  /** Where each block starts in `html` (and the last ends): the preview's
   * places, which the editor's scroll is matched to. */
  cuts: number[];
  /** The note's own theme (its `wechat_theme`): a built-in theme's id or a
   * template's file name; null when it uses the vault's. */
  ownTheme: string | null;
};

export type PublishResult =
  | { ok: true; updated: boolean }
  | { ok: false; error: "account" | "title" | "digest" | "cover" | "size" | "image" | "ip" | "denied" | "wechat"; message?: string; ip?: string | null };

const MARKDOWN = /\.(md|markdown)$/i;
const vaultScope = { scope: "vault" as const };
const DRAFT_KEY = "wechat_draft";

let style: Style = DEFAULT_STYLE;
let current: Article | null = null;
let openPath: string | null = null;

const labels = () => ({ links: t("end.links"), notes: t("end.notes") });

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** A front matter link (`[[a.png]]`, `![[a.png]]`, a path) as its target. */
const linkTarget = (v: string) => v.replace(/^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/, "$1").trim();

async function resolveImages(path: string, refs: ImageRef[]): Promise<Source[]> {
  const local = refs.map((r, i) => ({ r, i })).filter(({ r }) => !/^(https?:|data:)/i.test(r.target));
  const found = new Map<number, string | null>();
  if (local.length) {
    const links = local.map(({ r }) => {
      try {
        return decodeURIComponent(r.target);
      } catch {
        return r.target;
      }
    });
    const { links: resolved } = await call("atomd.vault.resolveLinks", { from: path, links });
    local.forEach(({ i }, k) => found.set(i, resolved[k]?.path ?? null));
  }
  return refs.map((r, i) => {
    if (/^(https?:|data:)/i.test(r.target)) return { kind: "url", url: r.target, alt: r.alt };
    const p = found.get(i);
    return p ? { kind: "file", path: p, alt: r.alt } : { kind: "missing", target: r.target, alt: r.alt };
  });
}

/** The cover of note `path`: its `cover` property, else its first image. */
async function coverOf(path: string, fm: Record<string, unknown>, images: Source[]): Promise<{ path: string | null; auto: boolean }> {
  const written = str(fm.cover);
  if (written && !/^https?:/i.test(written)) {
    const { links } = await call("atomd.vault.resolveLinks", { from: path, links: [linkTarget(written)] });
    if (links[0]?.path) return { path: links[0].path, auto: false };
  }
  const first = images.find((i): i is Extract<Source, { kind: "file" }> => i.kind === "file");
  return { path: first?.path ?? null, auto: true };
}

/** Makes vault image `cover` the open note's cover (its `cover` property),
 * or its first image again with null. */
async function setCover(cover: string | null) {
  if (!openPath) return;
  await call("atomd.vault.setFrontmatter", { path: openPath, ...(cover ? { set: { cover: `[[${cover}]]` } } : { remove: ["cover"] }) });
  refresh(0);
}

// ------------------------------------------------------------ theme templates

/** A theme template: a `.css` file in the themes folder, or a note there
 * with ```css blocks (as note-to-mp and wechat-converter keep them). */
export type ThemeFile = { name: string; path: string };

const THEME_FILE = /\.(css|md|markdown)$/i;
const DEFAULT_FOLDER = "公众号主题";
let themeList: ThemeFile[] | null = null;
const parsed = new Map<string, Template & { colors: string[] }>();

async function themesFolder(): Promise<string> {
  const s = await settings.get<{ themesFolder?: string }>();
  return str(s.themesFolder).replace(/^\/+|\/+$/g, "") || DEFAULT_FOLDER;
}

async function themeFiles(): Promise<ThemeFile[]> {
  if (themeList) return themeList;
  const folder = await themesFolder();
  const page = await vault.queryFiles({ where: { folder }, limit: 200 }).catch(() => null);
  themeList = (page?.rows ?? [])
    .filter((f) => THEME_FILE.test(f.path) && f.path.slice(0, f.path.lastIndexOf("/")) === folder)
    .map((f) => ({ name: f.path.split("/").pop()!, path: f.path }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return themeList;
}

/** The themes folder's file called `name`, with or without its extension. */
async function themeFile(name: string): Promise<ThemeFile | null> {
  return (await themeFiles()).find((f) => f.name === name || f.name.replace(THEME_FILE, "") === name) ?? null;
}

async function templateOf(name: string | null): Promise<(Template & { colors: string[] }) | null> {
  const file = name ? await themeFile(name) : null;
  if (!file) return null;
  let t = parsed.get(file.path);
  if (!t) {
    const f = await vault.read(file.path).catch(() => null);
    const css = cssOf(file.path, f?.text ?? "");
    t = { ...parseTemplate(css), colors: paletteOf(css) };
    parsed.set(file.path, t);
  }
  return t;
}

// A note's own theme (`wechat_theme: 优雅`, or a template's name).
const THEME_NAMES: Record<string, ThemeId> = {
  classic: "classic", 经典: "classic", simple: "simple", 简洁: "simple", elegant: "elegant", 优雅: "elegant",
  card: "card", 卡片: "card", ink: "ink", 墨韵: "ink", geek: "geek", 极客: "geek", fresh: "fresh", 清新: "fresh",
};

/** The look of note `fm`: its own theme or template, else the vault's. */
async function lookOf(fm: Record<string, unknown>): Promise<{ style: Style; template: Template | null; own: string | null }> {
  const own = str(fm.wechat_theme);
  const builtin = THEME_NAMES[own.toLowerCase()];
  if (builtin) return { style: { ...style, theme: builtin, template: null }, template: null, own: builtin };
  const file = own ? await themeFile(own) : null;
  if (file) return { style, template: await templateOf(file.name), own: file.name };
  return { style, template: await templateOf(style.template), own: null };
}

/** `text` of note `path` as an article. */
async function articleOf(path: string, text: string): Promise<Article> {
  const meta0 = await vault.readMetadata(path).catch(() => null);
  const look = await lookOf(meta0?.frontmatter ?? {});
  const r = render(text, look.style, labels(), look.template);
  anchors = r.anchors;
  const meta = meta0;
  const fm = meta?.frontmatter ?? {};
  const images = await resolveImages(path, r.images);
  const base = path.split("/").pop()!.replace(MARKDOWN, "");
  return {
    path,
    html: r.html,
    images,
    title: str(fm.title) || r.title || base,
    author: str(fm.author),
    digest: str(fm.digest) || str(fm.description) || str(fm.summary),
    source: str(fm.source),
    ...(await coverOf(path, fm, images).then((c) => ({ cover: c.path, coverAuto: c.auto }))),
    draft: str(fm[DRAFT_KEY]) || null,
    warnings: r.warnings,
    words: r.words,
    cuts: r.cuts,
    ownTheme: look.own,
  };
}

let pending: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> = Promise.resolve();

/** Renders the open note again, soon: a burst of keystrokes renders once. */
function refresh(delay = 180) {
  clearTimeout(pending);
  pending = setTimeout(() => {
    running = running.then(async () => {
      const doc = await editor.read().catch(() => null);
      if (!doc || !MARKDOWN.test(doc.path)) {
        if (current) {
          current = null;
          api.changed();
        }
        return;
      }
      const switched = openPath !== doc.path;
      openPath = doc.path;
      try {
        current = await articleOf(doc.path, doc.text);
        pairs = null;
      } catch (e) {
        console.error("render", e);
      }
      api.changed();
      if (switched) setTimeout(() => void followNow(doc.path).catch(() => {}), 300);
    });
  }, delay);
}

async function loadStyle() {
  style = readStyle(await call("atomd.storage.get", { key: "style", ...vaultScope }).catch(() => null));
}

// ------------------------------------------------------------ following the scroll

// The editor's blocks matched to the preview's, in order: [editor position,
// preview block]. Between two the scroll is interpolated, so a long list
// (one block here, an item per block there) still moves smoothly. Made
// when first needed after a render or an edit.
let anchors: string[] = [];
let pairs: [number, number][] | null = null;
let docEnd = 0;
/** When the preview last led: the editor's echo of it is not sent back. */
let previewLed = 0;

async function pairsOf(path: string): Promise<[number, number][]> {
  if (pairs) return pairs;
  const { blocks } = await call("atomd.editor.readTextBlocks", { path });
  const out: [number, number][] = [];
  let next = 0;
  for (const b of blocks) {
    const print = fingerprint(b.text).slice(0, 12);
    if (print.length < 2) continue;
    // A block of the editor's the preview doesn't have (the title) is
    // skipped, and so is one of the preview's (an image) a few on.
    for (let k = next; k < Math.min(anchors.length, next + 6); k++) {
      if (anchors[k].startsWith(print)) {
        out.push([b.from, k]);
        next = k + 1;
        break;
      }
    }
  }
  const last = blocks.at(-1);
  docEnd = last ? last.from + last.text.length + 1 : 0;
  pairs = out;
  return out;
}

/** Interpolates `x` along `pairs` from side `a` to side `b` (0: editor, 1: preview). */
function along(ps: [number, number][], x: number, a: 0 | 1, b: 0 | 1, end: [number, number]): number {
  if (!ps.length || x <= ps[0][a]) return ps.length ? ps[0][b] * Math.max(0, x / Math.max(1, ps[0][a])) : 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const q = ps[i + 1] ?? end;
    if (x < q[a] || i === ps.length - 1) {
      const f = q[a] > p[a] ? Math.min(1, (x - p[a]) / (q[a] - p[a])) : 0;
      return p[b] + f * (q[b] - p[b]);
    }
  }
  return end[b];
}

/** Scrolls the preview to where the editor shows `from`..`to` of note `path`. */
async function follow(path: string, from: number, to: number) {
  const ps = await pairsOf(path);
  const blocks = anchors.length;
  // At the very top or bottom, the preview's too.
  const at = from <= 1 ? -1 : to >= docEnd - 1 ? blocks : along(ps, from, 0, 1, [docEnd, blocks]);
  panel.post({ scroll: at });
}

host.on<{ path: string; from: number; to: number }>("atomd.editor.visibleRangeChanged", (d) => {
  if (!current || d.path !== openPath || Date.now() - previewLed < 350) return;
  void follow(d.path, d.from, d.to).catch(() => {});
});

/** A note just shown: the preview starts where its editor is. */
async function followNow(path: string) {
  const r = await call("atomd.editor.getVisibleRange", { path }).catch(() => null);
  if (r) await follow(path, r.from, r.to);
}

/** The preview scrolled to block `at` (a fraction in between): the editor follows. */
async function previewScrolled(at: number) {
  if (!current || !openPath) return;
  previewLed = Date.now();
  const ps = await pairsOf(openPath);
  const pos = at < 0 ? 0 : Math.round(along(ps, at, 1, 0, [docEnd, anchors.length]));
  await call("atomd.editor.scrollTo", { path: openPath, pos: Math.max(0, Math.min(pos, Math.max(0, docEnd - 1))) }).catch(() => {});
}

/** A new template: what it may hold, and a start. */
const STARTER = `/* 公众号主题模板：写 CSS，选择器用元素名，样式会写进每个元素里。
   能用的元素：h1–h6、p、strong、em、a、code、pre（代码块）、blockquote（引用和提示块）、
   ul、ol、li、table、th、td、img、figure、figcaption、hr、mark。
   标题里还有 .prefix、.content、.suffix（mdnice 主题的写法），也能用 ::before 和 ::after。
   微信不支持的（:hover、@media、position 等）会自动跳过。 */

h2 {
  text-align: center;
}

h2 .content {
  display: inline-block;
  padding: 2px 12px;
  color: #ffffff;
  background: #0f4c81;
  border-radius: 4px;
}

blockquote {
  border-left: 4px solid #0f4c81;
  background: #f6f8fa;
}
`;

// ------------------------------------------------------------ publishing

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", webp: "image/webp" };
const mimeOf = (path: string) => MIME[path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

async function bytesOf(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const f = await vault.read(path, "base64");
  const bin = atob(f.data ?? "");
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What it said last on its way to the draft box. */
const progress = (text: string) => panel.post({ progress: text });

/** Uploads `path` once per account: later publishes reuse its URL (or media id). */
async function upload(wx: Wechat, appId: string, path: string, cover: boolean): Promise<string> {
  const bytes = await bytesOf(path);
  const mime = mimeOf(path);
  const key = `${cover ? "cover" : "img"}/${appId}/${await hashOf(bytes)}`;
  const kept = await call("atomd.storage.get", { key, ...vaultScope }).catch(() => null);
  if (typeof kept === "string" && kept) return kept;
  if (!["image/png", "image/jpeg", "image/gif", "image/bmp"].includes(mime)) {
    throw new WechatError(-2, path);
  }
  const name = path.split("/").pop()!;
  let value: string;
  if (cover) value = (await wx.addImage(bytes, name, mime)).mediaId;
  else if ((mime === "image/png" || mime === "image/jpeg") && bytes.length < 1_000_000) value = await wx.uploadImage(bytes, name, mime);
  else value = (await wx.addImage(bytes, name, mime)).url;
  if (!value) throw new WechatError(-1, `upload ${name}`);
  await call("atomd.storage.set", { key, value, ...vaultScope });
  return value;
}

async function publish(): Promise<PublishResult> {
  const s = await settings.get<{ appId?: string; appSecret?: string; author?: string; comments?: boolean }>();
  const appId = str(s.appId);
  const appSecret = str(s.appSecret);
  if (!appId || !appSecret) return { ok: false, error: "account" };
  const doc = await editor.read();
  if (!doc || !MARKDOWN.test(doc.path)) return { ok: false, error: "wechat", message: t("publish.noNote") };
  const a = await articleOf(doc.path, doc.text);
  const author = a.author || str(s.author);
  if ([...a.title].length > LIMITS.title) return { ok: false, error: "title", message: String(LIMITS.title) };
  if ([...a.digest].length > LIMITS.digest) return { ok: false, error: "digest", message: String(LIMITS.digest) };
  if (!a.cover) return { ok: false, error: "cover" };
  const wx = new Wechat({ appId, appSecret });
  try {
    const urls: string[] = [];
    const files = a.images.filter((i) => i.kind === "file").length;
    let done = 0;
    for (const img of a.images) {
      if (img.kind === "file") {
        progress(t("publish.uploading", { done: done + 1, count: files }));
        urls.push(await upload(wx, appId, img.path, false));
        done++;
      } else urls.push(img.kind === "url" ? img.url : "");
    }
    progress(t("publish.cover"));
    const thumb = await upload(wx, appId, a.cover, true);
    const content = a.html.replace(/\{\{img:(\d+)\}\}/g, (_, n: string) => urls[Number(n)] ?? "");
    if (new TextEncoder().encode(content).length > LIMITS.contentBytes) return { ok: false, error: "size" };
    const article = {
      title: a.title,
      ...(author ? { author: [...author].slice(0, LIMITS.author).join("") } : {}),
      ...(a.digest ? { digest: a.digest } : {}),
      ...(a.source ? { content_source_url: a.source } : {}),
      content,
      thumb_media_id: thumb,
      need_open_comment: (s.comments ? 1 : 0) as 0 | 1,
    };
    progress(t("publish.saving"));
    if (a.draft) {
      try {
        await wx.updateDraft(a.draft, article);
        return { ok: true, updated: true };
      } catch (e) {
        if (!(e instanceof WechatError && GONE.has(e.code))) throw e;
      }
    }
    const id = await wx.addDraft(article);
    await call("atomd.vault.setFrontmatter", { path: doc.path, set: { [DRAFT_KEY]: id } }).catch(() => {});
    return { ok: true, updated: false };
  } catch (e) {
    if (e instanceof WechatError) {
      if (e.code === 40164) return { ok: false, error: "ip", ip: e.ip };
      if (e.code === 48001) return { ok: false, error: "denied" };
      if (e.code === -2) return { ok: false, error: "image", message: e.message };
      if (e.code === 40013 || e.code === 40125) return { ok: false, error: "account" };
      return { ok: false, error: "wechat", message: `${e.code} ${e.message}` };
    }
    return { ok: false, error: "wechat", message: String((e as Error)?.message ?? e) };
  }
}

// ------------------------------------------------------------ what the panel asks

export const api = serve({
  /** The open note as an article; null when no note is open. */
  article: async () => {
    if (!current) refresh(0);
    return current;
  },
  style: () => style,
  setStyle: async (next: Partial<Style>) => {
    style = readStyle({ ...style, ...next });
    await call("atomd.storage.set", { key: "style", value: style, ...vaultScope });
    refresh(0);
    return style;
  },
  /** Writes the article's title, author, digest or original link into the note's front matter. */
  setMeta: async (meta: { title?: string; author?: string; digest?: string; source?: string }) => {
    if (!openPath) return null;
    const set: Record<string, string> = {};
    const remove: string[] = [];
    for (const [k, v] of Object.entries(meta)) {
      if (typeof v !== "string") continue;
      if (v.trim()) set[k] = v.trim();
      else remove.push(k);
    }
    await call("atomd.vault.setFrontmatter", { path: openPath, set, remove });
    refresh(0);
    return null;
  },
  /** Gives the open note its own theme (a built-in theme's id or a
   * template's file name), or back to the vault's with null. */
  setNoteTheme: async (name: string | null) => {
    if (!openPath) return null;
    const own = name === null ? null : THEMES.includes(name as ThemeId) ? t(`theme.${name}`) : name.replace(THEME_FILE, "");
    await call("atomd.vault.setFrontmatter", { path: openPath, ...(own === null ? { remove: ["wechat_theme"] } : { set: { wechat_theme: own } }) });
    refresh(0);
    return null;
  },
  /** Makes vault image `path` the cover; null: the first image again. */
  setCover: async (path: string | null) => {
    await setCover(path);
    return null;
  },
  /** Keeps image `data` (base64) picked from the device as an attachment of
   * the open note, and makes it the cover. */
  addCover: async (image: { name: string; data: string; mime?: string }) => {
    if (!openPath) return null;
    const { path } = await call("atomd.vault.attach", { to: openPath, name: image.name, data: image.data, mime: image.mime });
    await setCover(path);
    return path;
  },
  /** The templates in the themes folder, and the folder. */
  themes: async () => ({
    folder: await themesFolder(),
    files: await Promise.all((await themeFiles()).map(async (f) => ({ ...f, colors: (await templateOf(f.name))?.colors ?? [] }))),
  }),
  /** Makes a template in the themes folder from `css` (a starter when
   * none), picks it and opens it. */
  newTheme: async (css?: string) => {
    const folder = await themesFolder();
    const names = new Set((await themeFiles()).map((f) => f.name));
    const stem = css ? t("theme.imported") : t("theme.mine");
    let name = `${stem}.css`;
    for (let n = 2; names.has(name); n++) name = `${stem} ${n}.css`;
    const path = `${folder}/${name}`;
    await call("atomd.vault.createFolder", { path: folder }).catch(() => {});
    await vault.create(path, { text: css?.trim() ? `${css.trim()}\n` : STARTER });
    themeList = null;
    style = readStyle({ ...style, template: name });
    await call("atomd.storage.set", { key: "style", value: style, ...vaultScope });
    if (!css) await call("atomd.workspace.openFile", { path });
    refresh(0);
    return style;
  },
  /** Opens the template in use. */
  /** Opens template `name` (the vault's when none) for editing. */
  editTheme: async (name?: string) => {
    const file = await themeFile(name ?? style.template ?? "");
    if (file) await call("atomd.workspace.openFile", { path: file.path });
    return null;
  },
  hasAccount: async () => {
    const s = await settings.get<{ appId?: string; appSecret?: string }>();
    return Boolean(str(s.appId) && str(s.appSecret));
  },
  publish,
  previewScrolled,
  openBackend: () => call("atomd.app.openUrl", { url: "https://mp.weixin.qq.com/" }),
});

editor.onFileChanged(() => refresh(0));
editor.onEdited(() => {
  pairs = null;
  refresh();
});
vault.onChanged((batch) => {
  // A template saved shows at once, as wechat-converter's does.
  void themesFolder().then((folder) => {
    const inside = (p?: string) => !!p && p.startsWith(`${folder}/`);
    if (batch.all || batch.changes.some((c) => inside(c.path) || inside(c.from))) {
      themeList = null;
      parsed.clear();
      api.changed();
      refresh(150);
    } else if (openPath) refresh(400);
  });
});

settings.onChanged((key) => {
  if (key !== "themesFolder") return;
  themeList = null;
  parsed.clear();
  api.changed();
  refresh(0);
});

commands.onInvoked((id) => {
  if (id === "wechat.open") void call("atomd.view.open", { view: "article" });
});

void loadStyle().then(() => refresh(0));
