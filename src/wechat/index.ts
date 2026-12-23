// WeChat articles, the plugin's side: a note drawn as the HTML WeChat keeps,
// its look (a theme, a template of the themes folder, a few knobs), and the
// account's draft box.
import { call, editor, settings, t, vault } from "atomd";
import { type DocBase, type Drawn, MARKDOWN, type NoteInput, baseName, coverOf, resolveImages, str } from "../note";
import { Templates } from "../folder";
import { GONE, LIMITS, Wechat, WechatError } from "./api";
import { type Warning, render } from "./render";
import { DEFAULT_STYLE, type Style, THEMES, type ThemeId, readStyle } from "./style";
import { type Template, cssOf, paletteOf, parseTemplate } from "./template";

/** What the panel draws: a note as a WeChat article. */
export type Article = DocBase & {
  platform: "wechat";
  html: string;
  author: string;
  digest: string;
  source: string;
  /** The draft it was sent to, when it was. */
  draft: string | null;
  warnings: Warning[];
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

/** What the platform needs of the plugin around it. */
export type Host = {
  /** The note the panel shows. */
  openPath: () => string | null;
  /** Draws the open note again (after `delay` ms). */
  refresh: (delay?: number) => void;
  /** Tells the panel to ask again. */
  changed: () => void;
  /** Says what publishing does now. */
  progress: (text: string) => void;
};

const vaultScope = { scope: "vault" as const };
const STYLE_KEY = "style/wechat";
const DRAFT_KEY = "wechat_draft";
const THEME_KEY = "wechat_theme";
const THEME_FILE = /\.(css|md|markdown)$/i;

// A note's own theme (`wechat_theme: 优雅`, or a template's name).
const THEME_NAMES: Record<string, ThemeId> = {
  classic: "classic", 经典: "classic", simple: "simple", 简洁: "simple", elegant: "elegant", 优雅: "elegant",
  card: "card", 卡片: "card", ink: "ink", 墨韵: "ink", geek: "geek", 极客: "geek", fresh: "fresh", 清新: "fresh",
};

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

type Settings = { wechatAppId?: string; wechatAppSecret?: string; wechatAuthor?: string; wechatComments?: boolean };

export function createWechat(host: Host) {
  let style: Style = DEFAULT_STYLE;
  const templates = new Templates<Template & { colors: string[] }>("公众号", THEME_FILE, (path, text) => {
    const css = cssOf(path, text);
    return { ...parseTemplate(css), colors: paletteOf(css) };
  });
  const labels = () => ({ links: t("end.links"), notes: t("end.notes") });

  /** The look of a note with front matter `fm`: its own theme or template, else the vault's. */
  async function lookOf(fm: Record<string, unknown>): Promise<{ style: Style; template: Template | null; own: string | null }> {
    const own = str(fm[THEME_KEY]);
    const builtin = THEME_NAMES[own.toLowerCase()];
    if (builtin) return { style: { ...style, theme: builtin, template: null }, template: null, own: builtin };
    const file = own ? await templates.find(own) : null;
    if (file) return { style, template: await templates.get(file.name), own: file.name };
    return { style, template: await templates.get(style.template), own: null };
  }

  async function draw({ path, text, fm }: NoteInput): Promise<Drawn<Article>> {
    const look = await lookOf(fm);
    const r = render(text, look.style, labels(), look.template);
    const images = await resolveImages(path, r.images);
    const doc: Article = {
      platform: "wechat",
      path,
      html: r.html,
      images,
      title: str(fm.title) || r.title || baseName(path),
      author: str(fm.author),
      digest: str(fm.digest) || str(fm.description) || str(fm.summary),
      source: str(fm.source),
      ...(await coverOf(path, fm, images)),
      draft: str(fm[DRAFT_KEY]) || null,
      warnings: r.warnings,
      words: r.words,
      cuts: r.cuts,
      ownTheme: look.own,
    };
    return { doc, anchors: r.anchors };
  }

  async function account() {
    const s = await settings.get<Settings>();
    return { appId: str(s.wechatAppId), appSecret: str(s.wechatAppSecret), author: str(s.wechatAuthor), comments: !!s.wechatComments };
  }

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
    const s = await account();
    if (!s.appId || !s.appSecret) return { ok: false, error: "account" };
    const doc = await editor.read();
    if (!doc || !MARKDOWN.test(doc.path)) return { ok: false, error: "wechat", message: t("publish.noNote") };
    const meta = await vault.readMetadata(doc.path).catch(() => null);
    const { doc: a } = await draw({ path: doc.path, text: doc.text, fm: meta?.frontmatter ?? {} });
    const author = a.author || s.author;
    if ([...a.title].length > LIMITS.title) return { ok: false, error: "title", message: String(LIMITS.title) };
    if ([...a.digest].length > LIMITS.digest) return { ok: false, error: "digest", message: String(LIMITS.digest) };
    if (!a.cover) return { ok: false, error: "cover" };
    const wx = new Wechat({ appId: s.appId, appSecret: s.appSecret });
    try {
      const urls: string[] = [];
      const files = a.images.filter((i) => i.kind === "file").length;
      let done = 0;
      for (const img of a.images) {
        if (img.kind === "file") {
          host.progress(t("publish.uploading", { done: done + 1, count: files }));
          urls.push(await upload(wx, s.appId, img.path, false));
          done++;
        } else urls.push(img.kind === "url" ? img.url : "");
      }
      host.progress(t("publish.cover"));
      const thumb = await upload(wx, s.appId, a.cover, true);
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
      host.progress(t("publish.saving"));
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

  const saveStyle = () => call("atomd.storage.set", { key: STYLE_KEY, value: style, ...vaultScope });

  /** What the panel asks of WeChat's side. */
  const api = {
    wechatStyle: () => style,
    setWechatStyle: async (next: Partial<Style>) => {
      style = readStyle({ ...style, ...next });
      await saveStyle();
      host.refresh(0);
      return style;
    },
    /** Gives the open note its own theme (a built-in theme's id or a
     * template's file name), or back to the vault's with null. */
    setWechatNoteTheme: async (name: string | null) => {
      const path = host.openPath();
      if (!path) return null;
      const own = name === null ? null : THEMES.includes(name as ThemeId) ? t(`theme.${name}`) : name.replace(THEME_FILE, "");
      await call("atomd.vault.setFrontmatter", { path, ...(own === null ? { remove: [THEME_KEY] } : { set: { [THEME_KEY]: own } }) });
      host.refresh(0);
      return null;
    },
    /** The templates in the themes folder, and the folder. */
    wechatThemes: async () => ({
      folder: await templates.folder(),
      files: await Promise.all((await templates.files()).map(async (f) => ({ ...f, colors: (await templates.get(f.name))?.colors ?? [] }))),
    }),
    /** Makes a template in the themes folder from `css` (a starter when
     * none), picks it and opens it. */
    newWechatTheme: async (css?: string) => {
      const file = await templates.create(css ? t("theme.imported") : t("theme.mine"), "css", css?.trim() ? `${css.trim()}\n` : STARTER);
      style = readStyle({ ...style, template: file.name });
      await saveStyle();
      if (!css) await call("atomd.workspace.openFile", { path: file.path });
      host.refresh(0);
      return style;
    },
    /** Opens template `name` (the vault's when none) for editing. */
    editWechatTheme: async (name?: string) => {
      const file = await templates.find(name ?? style.template ?? "");
      if (file) await call("atomd.workspace.openFile", { path: file.path });
      return null;
    },
    hasWechatAccount: async () => {
      const s = await account();
      return Boolean(s.appId && s.appSecret);
    },
    publishWechat: publish,
    openWechatBackend: () => call("atomd.app.openUrl", { url: "https://mp.weixin.qq.com/" }),
  };

  return {
    id: "wechat" as const,
    draw,
    api,
    async load() {
      style = readStyle(await call("atomd.storage.get", { key: STYLE_KEY, ...vaultScope }).catch(() => null));
    },
    /** Files changed: true when a template did (the panel asks again). */
    async touched(paths: (string | undefined)[], all: boolean): Promise<boolean> {
      if (!all && !(await templates.inside(paths))) return false;
      templates.forget();
      return true;
    },
    /** The themes folder moved. */
    forget() {
      templates.forget();
    },
  };
}
