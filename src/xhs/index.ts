// 小红书, the plugin's side: a note drawn as 3:4 cards and a post's text,
// and the cards' look (a theme, a template of the themes folder, knobs).
// The panel lays the cards out and saves them as pictures (ui/xhs-page.ts);
// a tab of its own fills them into the creator page (panels/XhsFill.tsx).
import { call, t, vault } from "atomd";
import { type DocBase, type Drawn, type NoteInput, baseName, coverOf, resolveImages, str } from "../note";
import { Templates } from "../folder";
import { cssOf } from "../wechat/template";
import { cardCss } from "./looks";
import { renderXhs } from "./render";
import { DEFAULT_XHS_STYLE, type XhsStyle, readXhsStyle } from "./style";

/** What 小红书 takes. */
export const XHS_LIMITS = { title: 20, text: 1000, images: 18 };

/** What the panel draws: a note as 小红书 cards and the post's text. */
export type XhsDoc = DocBase & {
  platform: "xhs";
  /** The cards' blocks (src/xhs/render.ts). */
  html: string;
  /** The cards' CSS. */
  css: string;
  /** What the first card says, when it isn't the cover picture. */
  sub: string;
  /** The first card is the cover picture (picked in `cover`), not a title card. */
  photoCover: boolean;
  /** The post's text: `xhs_text`, else the note as plain text; its topics after it. */
  text: string;
  /** The text without its topics: what the fill types before it picks them. */
  body: string;
  /** The text is the note's own `xhs_text`. */
  ownText: boolean;
  /** The note's tags, as 小红书 topics. */
  topics: string[];
  signature: string;
  pageNumbers: boolean;
};

export type Host = {
  openPath: () => string | null;
  refresh: (delay?: number) => void;
};

const vaultScope = { scope: "vault" as const };
const STYLE_KEY = "style/xhs";
const TEMPLATE_FILE = /\.(css|md|markdown)$/i;

const STARTER = `/* 小红书卡片模板：写 CSS，画在主题上面。
   每张卡片是 .card（360×480，保存时放大三倍）；封面卡片还有 .cover，图片封面是 .photo。
   正文在 .body 里：h2、h3、p、ul、ol、li、blockquote、pre、code、mark、strong、img、table；
   标题文字包在 span.h 里，#标签 是 .tag；页脚是 .foot。 */

.card {
  background: #fff8f0;
}

.body h2 {
  color: #d9480f;
}
`;

/** The note's tags (`tags: [a, b]`, `tags: a, b`) without their `#`. */
function tagsOf(fm: Record<string, unknown>): string[] {
  const raw = fm.tags ?? fm.tag;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,，\s]+/) : [];
  return [...new Set(list.map((x) => str(x).replace(/^#/, "")).filter(Boolean))];
}

export function createXhs(host: Host) {
  let style: XhsStyle = DEFAULT_XHS_STYLE;
  const templates = new Templates<string>("小红书", TEMPLATE_FILE, cssOf);

  async function draw({ path, text, fm }: NoteInput): Promise<Drawn<XhsDoc>> {
    const r = renderXhs(text, style.pageByH2);
    const images = await resolveImages(path, r.images);
    const cover = await coverOf(path, fm, images);
    const topics = tagsOf(fm);
    const own = str(fm.xhs_text);
    const body = own || r.text;
    const doc: XhsDoc = {
      platform: "xhs",
      path,
      html: r.blocks.join(""),
      css: cardCss(style, await templates.get(style.template)),
      images,
      title: str(fm.xhs_title) || str(fm.title) || r.title || baseName(path),
      sub: str(fm.subtitle) || str(fm.digest) || str(fm.description) || str(fm.summary),
      ...cover,
      photoCover: !cover.coverAuto && !!cover.cover,
      text: topics.length ? `${body}\n\n${topics.map((x) => `#${x}`).join(" ")}` : body,
      body,
      ownText: !!own,
      topics,
      signature: style.signature,
      pageNumbers: style.pageNumbers,
      words: r.words,
    };
    return { doc, anchors: r.anchors };
  }

  const saveStyle = () => call("atomd.storage.set", { key: STYLE_KEY, value: style, ...vaultScope });

  /** The note the fill tab was last asked to fill. */
  let filling: string | null = null;

  const api = {
    xhsStyle: () => style,
    setXhsStyle: async (next: Partial<XhsStyle>) => {
      style = readXhsStyle({ ...style, ...next });
      await saveStyle();
      host.refresh(0);
      return style;
    },
    /** Note `path` as cards, whatever the panel shows: what the fill tab draws. */
    xhsDoc: async (path: string) => {
      const f = await vault.read(path).catch(() => null);
      if (!f) return null;
      const meta = await vault.readMetadata(path).catch(() => null);
      return (await draw({ path, text: f.text ?? "", fm: meta?.frontmatter ?? {} })).doc;
    },
    /** Fills the creator page with note `path`: the fill tab, open or
     * opened, starts over with it. */
    fillXhs: async (path: string) => {
      filling = path;
      await call("atomd.panel.post", { data: { fill: path }, view: "xhs-fill" });
      await call("atomd.view.open", { view: "xhs-fill", state: { path }, placement: "tab" });
    },
    /** The note the fill tab fills, last asked for. */
    fillTarget: () => filling,
    /** The templates in the themes folder, and the folder. */
    xhsThemes: async () => ({ folder: await templates.folder(), files: await templates.files() }),
    /** Makes a template from `css` (a starter when none), picks it and, when new, opens it. */
    newXhsTheme: async (css?: string) => {
      const file = await templates.create(css ? t("theme.imported") : t("theme.mine"), "css", css?.trim() ? `${css.trim()}\n` : STARTER);
      style = readXhsStyle({ ...style, template: file.name });
      await saveStyle();
      if (!css) await call("atomd.workspace.openFile", { path: file.path });
      host.refresh(0);
      return style;
    },
    editXhsTheme: async (name?: string) => {
      const file = await templates.find(name ?? style.template ?? "");
      if (file) await call("atomd.workspace.openFile", { path: file.path });
      return null;
    },
  };

  return {
    id: "xhs" as const,
    draw,
    api,
    async load() {
      style = readXhsStyle(await call("atomd.storage.get", { key: STYLE_KEY, ...vaultScope }).catch(() => null));
    },
    async touched(paths: (string | undefined)[], all: boolean): Promise<boolean> {
      if (!all && !(await templates.inside(paths))) return false;
      templates.forget();
      return true;
    },
    forget() {
      templates.forget();
    },
  };
}
