// WeChat articles: the open note as WeChat shows it, copied for its editor
// or sent to the account's draft box. This background follows the open
// note and renders it; the panel (panels/Wechat.tsx) shows, copies and
// asks to publish.
import { call, commands, editor, panel, serve, settings, t, vault } from "atomd";
// Ships manifest.json, the icon, the translations and the panel in the package.
import "./atomd/assets";
import { type ImageRef, type Warning, render } from "./src/render";
import { DEFAULT_STYLE, type Style, readStyle } from "./src/style";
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
  /** The draft it was sent to, when it was. */
  draft: string | null;
  warnings: Warning[];
  words: number;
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

async function coverPath(path: string, fm: Record<string, unknown>, images: Source[]): Promise<string | null> {
  const written = str(fm.cover);
  if (written && !/^https?:/i.test(written)) {
    const { links } = await call("atomd.vault.resolveLinks", { from: path, links: [linkTarget(written)] });
    if (links[0]?.path) return links[0].path;
  }
  return images.find((i): i is Extract<Source, { kind: "file" }> => i.kind === "file")?.path ?? null;
}

/** `text` of note `path` as an article. */
async function articleOf(path: string, text: string): Promise<Article> {
  const r = render(text, style, labels());
  const meta = await vault.readMetadata(path).catch(() => null);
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
    cover: await coverPath(path, fm, images),
    draft: str(fm[DRAFT_KEY]) || null,
    warnings: r.warnings,
    words: r.words,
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
      openPath = doc.path;
      try {
        current = await articleOf(doc.path, doc.text);
      } catch (e) {
        console.error("render", e);
      }
      api.changed();
    });
  }, delay);
}

async function loadStyle() {
  style = readStyle(await call("atomd.storage.get", { key: "style", ...vaultScope }).catch(() => null));
}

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
  hasAccount: async () => {
    const s = await settings.get<{ appId?: string; appSecret?: string }>();
    return Boolean(str(s.appId) && str(s.appSecret));
  },
  publish,
  openBackend: () => call("atomd.app.openUrl", { url: "https://mp.weixin.qq.com/" }),
});

editor.onFileChanged(() => refresh(0));
editor.onEdited(() => refresh());
vault.onChanged(() => {
  if (openPath) refresh(400);
});

commands.onInvoked((id) => {
  if (id === "wechat.open") void call("atomd.view.open", { view: "article" });
});

void loadStyle().then(() => refresh(0));
