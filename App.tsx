// Publish: the open note as each platform shows it, and the way there. This
// background follows the open note and draws it for the platform the panel
// shows (src/<platform>); the panel (panels/Publish.tsx) shows, copies and
// publishes it.
import { host } from "nsh";
import { call, commands, editor, panel, serve, settings, vault } from "atomd";
// Ships manifest.json, the icon, the translations and the panel in the package.
import "./atomd/assets";
import { edited, follow, followNow, lead, setAnchors } from "./src/follow";
import { MARKDOWN, type PlatformId, PLATFORMS } from "./src/note";
import { type Article, createWechat } from "./src/wechat";
import { type XhsDoc, createXhs } from "./src/xhs";

export type { Source } from "./src/note";
export type { Article, PublishResult } from "./src/wechat";
export type { XhsDoc } from "./src/xhs";

/** A note as the panel's platform draws it. */
export type Doc = Article | XhsDoc;

let openPath: string | null = null;
let current: Doc | null = null;
let showing: PlatformId = "wechat";

/** The platform picked last for each note (by path, the newest last): a
 * note opens on its own. Kept for the vault, a few hundred at most. */
const CHOSEN_KEY = "platforms";
const CHOSEN_MAX = 500;
let chosen: Record<string, PlatformId> = {};
const keepChosen = () => call("atomd.storage.set", { key: CHOSEN_KEY, value: chosen, scope: "vault" }).catch(() => {});

function choose(path: string, id: PlatformId) {
  if (chosen[path] === id) return;
  delete chosen[path];
  chosen[path] = id;
  const paths = Object.keys(chosen);
  for (const old of paths.slice(0, Math.max(0, paths.length - CHOSEN_MAX))) delete chosen[old];
  void keepChosen();
}

const wechat = createWechat({
  openPath: () => openPath,
  refresh: (delay) => refresh(delay),
  changed: () => api.changed(),
  progress: (text) => panel.post({ progress: text }),
});
const xhs = createXhs({ openPath: () => openPath, refresh: (delay) => refresh(delay) });
const platforms = { wechat, xhs };

let pending: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> = Promise.resolve();

/** Draws the open note again, soon: a burst of keystrokes draws once. */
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
      // A note opens on the platform it was last shown on.
      const own = switched ? chosen[doc.path] : undefined;
      if (own && own !== showing && PLATFORMS.includes(own)) {
        showing = own;
        panel.post({ platform: own });
      }
      try {
        const meta = await vault.readMetadata(doc.path).catch(() => null);
        const drawn = await platforms[showing].draw({ path: doc.path, text: doc.text, fm: meta?.frontmatter ?? {} });
        current = drawn.doc;
        setAnchors(drawn.anchors);
      } catch (e) {
        console.error("draw", e);
      }
      api.changed();
      if (switched) setTimeout(() => void followNow(doc.path).catch(() => {}), 300);
    });
  }, delay);
}

function show(id: PlatformId) {
  if (!PLATFORMS.includes(id) || id === showing) return;
  showing = id;
  current = null;
  refresh(0);
}

/** Makes vault image `cover` the open note's cover (its `cover` property),
 * or its first image again with null. */
async function setCover(cover: string | null) {
  if (!openPath) return;
  await call("atomd.vault.setFrontmatter", { path: openPath, ...(cover ? { set: { cover: `[[${cover}]]` } } : { remove: ["cover"] }) });
  refresh(0);
}

export const api = serve({
  /** The open note as the panel's platform draws it; null when no note is open. */
  doc: async () => {
    if (!current) refresh(0);
    return current;
  },
  /** The panel shows platform `id` now. */
  show: async (id: PlatformId) => {
    show(id);
    return null;
  },
  /** The user picked platform `id` for the open note: it opens on it again. */
  pick: async (id: PlatformId) => {
    if (openPath && PLATFORMS.includes(id)) choose(openPath, id);
    show(id);
    return null;
  },
  /** Writes properties (title, author, digest, original link…) into the
   * note's front matter; an empty one is removed. */
  setMeta: async (meta: Record<string, string>) => {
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
  /** The preview scrolled to block `at` (a fraction in between): the editor follows. */
  previewScrolled: async (at: number) => {
    if (current && openPath) await lead(openPath, at);
    return null;
  },
  ...wechat.api,
  ...xhs.api,
});

host.on<{ path: string; from: number; to: number }>("atomd.editor.visibleRangeChanged", (d) => {
  if (!current || d.path !== openPath) return;
  void follow(d.path, d.from, d.to).catch(() => {});
});

editor.onFileChanged(() => refresh(0));
editor.onEdited(() => {
  edited();
  refresh();
});
vault.onChanged((batch) => {
  const paths = batch.changes.flatMap((c) => [c.path, c.from]);
  // A renamed note keeps its platform.
  let moved = false;
  for (const c of batch.changes) {
    if (c.from && chosen[c.from]) {
      chosen[c.path] = chosen[c.from];
      delete chosen[c.from];
      moved = true;
    }
  }
  if (moved) void keepChosen();
  void Promise.all(PLATFORMS.map((p) => platforms[p].touched(paths, !!batch.all))).then((touched) => {
    // A template saved shows at once, as wechat-converter's does.
    if (touched.some(Boolean)) {
      api.changed();
      refresh(150);
    } else if (openPath) refresh(400);
  });
});

settings.onChanged((key) => {
  if (key !== "themesFolder") return;
  for (const p of PLATFORMS) platforms[p].forget();
  api.changed();
  refresh(0);
});

commands.onInvoked((id) => {
  if (id === "publish.open") void call("atomd.view.open", { view: "publish" });
});

void Promise.all([
  ...PLATFORMS.map((p) => platforms[p].load()),
  call("atomd.storage.get", { key: CHOSEN_KEY, scope: "vault" }).then(
    (v) => {
      if (v && typeof v === "object") chosen = v as Record<string, PlatformId>;
    },
    () => {},
  ),
]).then(() => refresh(0));
