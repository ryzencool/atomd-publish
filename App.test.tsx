import { expect, open, test } from "nsh/test";
import { fakeAtomd } from "atomd/test";
import en from "./i18n/en.json";
import type { Article, PublishResult } from "./App";
import { render } from "./src/wechat/render";
import { DEFAULT_STYLE, THEMES } from "./src/wechat/style";
import { cssOf, parseTemplate } from "./src/wechat/template";
import type { XhsDoc } from "./src/xhs";
import { renderXhs } from "./src/xhs/render";

const labels = { links: "Links", notes: "Notes" };

test("writes HTML WeChat keeps: inline styles only, no line breaks between tags", () => {
  const md = [
    "# Title",
    "",
    "Text with **bold**, `code`, ==mark== and [a link](https://example.com).",
    "",
    "- one",
    "  - nested",
    "- [x] done",
    "",
    "```js",
    "if (a) {\n  b();\n}",
    "```",
    "",
    "> [!tip] Tip",
    "> body",
  ].join("\n");
  const r = render(md, DEFAULT_STYLE, labels);
  expect(r.title).toBe("Title");
  expect(r.html).not.toMatch(/\s(class|id|data-[\w-]+)=/);
  expect(r.html).not.toMatch(/>\s*\n\s*</);
  expect(r.html).not.toMatch(/<(ul|ol|li|blockquote|h1)\b/);
  // The link outside WeChat becomes a numbered note at the end.
  expect(r.html).toContain("Links");
  expect(r.html).toContain("https://example.com");
  // Code keeps its indent and its lines.
  expect(r.html).toContain("&nbsp;&nbsp;");
  expect(r.html).toContain("<br>");
});

test("keeps links to WeChat articles as links, and images as slots", () => {
  const r = render("[post](https://mp.weixin.qq.com/s/x)\n\n![[a.png|300]]\n\n![b](https://x.com/b.jpg)", DEFAULT_STYLE, labels);
  expect(r.html).toContain('href="https://mp.weixin.qq.com/s/x"');
  expect(r.html).not.toContain("Links");
  expect(r.images.map((i) => i.target)).toEqual(["a.png", "https://x.com/b.jpg"]);
  expect(r.html).toContain("{{img:0}}");
  expect(r.html).toContain("{{img:1}}");
});

function vaultWith(files: Record<string, string>, extra: Record<string, (d: never) => unknown> = {}) {
  const stored = new Map<string, unknown>();
  const frontmatter: { path: string; set: Record<string, unknown>; remove?: string[] }[] = [];
  const atomd = fakeAtomd(files, {
    pluginId: "publish",
    i18n: { en },
    locale: "en",
    handlers: {
      "atomd.storage.get": ({ key }: { key: string }) => stored.get(key) ?? null,
      "atomd.storage.set": ({ key, value }: { key: string; value: unknown }) => void stored.set(key, value),
      "atomd.vault.resolveLinks": ({ links }: { links: string[] }) => ({
        links: links.map((l) => (files[l] !== undefined ? { path: l } : null)),
      }),
      "atomd.vault.setFrontmatter": (d: { path: string; set: Record<string, unknown>; remove?: string[] }) => {
        frontmatter.push(d);
        return null;
      },
      ...extra,
    } as never,
  });
  return { atomd, stored, frontmatter };
}

const article = async (atomd: ReturnType<typeof fakeAtomd>, app: Parameters<typeof atomd.ask>[0], until: (a: Article) => boolean) => {
  for (let i = 0; i < 100; i++) {
    const a = (await atomd.ask(app, "doc", undefined, "publish")) as Article | null;
    if (a && until(a)) return a;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("the article never showed");
};

test("shows the open note as an article: title, images, cover", async () => {
  const { atomd } = vaultWith({ "Post.md": "# Hello\n\nText.\n\n![[cat.png]]\n\n![[gone.png]]", "cat.png": "" });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  const a = await article(atomd, app, (a) => a.path === "Post.md");
  expect(a.title).toBe("Hello");
  expect(a.images.map((i) => i.kind)).toEqual(["file", "missing"]);
  expect(a.cover).toBe("cat.png");
  expect(a.html).not.toContain("Hello");
});

test("keeps the style for the vault and renders with it", async () => {
  const { atomd, stored } = vaultWith({ "Post.md": "## Part\n\nText." });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  await article(atomd, app, () => true);
  await atomd.ask(app, "setWechatStyle", { color: "#07C160", size: 99 }, "publish");
  const kept = stored.get("style/wechat") as { color: string; size: number };
  expect(kept.color).toBe("#07C160");
  expect(kept.size).toBe(DEFAULT_STYLE.size);
  const a = await article(atomd, app, (a) => a.html.includes("#07C160"));
  expect(a.html).toContain("#07C160");
});

test("writes title and summary into the note's properties, and clears empty ones", async () => {
  const { atomd, frontmatter } = vaultWith({ "Post.md": "Text." });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  await article(atomd, app, () => true);
  await atomd.ask(app, "setMeta", { title: " New ", digest: "" }, "publish");
  expect(frontmatter).toEqual([{ path: "Post.md", set: { title: "New" }, remove: ["digest"] }]);
});

test("asks for an account before it publishes", async () => {
  const { atomd } = vaultWith({ "Post.md": "Text." });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  expect(await atomd.ask(app, "hasWechatAccount", undefined, "publish")).toBe(false);
  const r = (await atomd.ask(app, "publishWechat", undefined, "publish")) as PublishResult;
  expect(r).toEqual({ ok: false, error: "account" });
});

test("cuts the article into its blocks, each with a fingerprint", () => {
  const r = render("Alpha **one**.\n\n## Beta\n\n- x\n- y", DEFAULT_STYLE, labels);
  expect(r.cuts.length).toBe(r.anchors.length + 1);
  const inner = r.html.slice(r.cuts[0], r.cuts.at(-1));
  expect(r.cuts.slice(0, -1).map((c, i) => r.html.slice(c, r.cuts[i + 1])).join("")).toBe(inner);
  expect(r.anchors).toEqual(["alphaone", "beta", "xy"]);
});

test("scrolls the editor to the block the preview shows", async () => {
  const scrolled: number[] = [];
  const { atomd } = vaultWith({ "Post.md": "# T\n\nAlpha one.\n\nBeta two.\n\nGamma three." }, {
    "atomd.editor.readTextBlocks": () => ({
      version: 1,
      blocks: [{ from: 0, type: "h1", text: "T" }, { from: 3, type: "text", text: "Alpha one." }, { from: 15, type: "text", text: "Beta two." }, { from: 26, type: "text", text: "Gamma three." }],
    }),
    "atomd.editor.scrollTo": (d: { pos: number }) => {
      scrolled.push(d.pos);
      return null;
    },
  });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  await article(atomd, app, () => true);
  await atomd.ask(app, "previewScrolled", 1, "publish");
  await atomd.ask(app, "previewScrolled", 1.5, "publish");
  await atomd.ask(app, "previewScrolled", -1, "publish");
  expect(scrolled).toEqual([15, 21, 0]);
});

const MDNICE = `
#nice { --main: #ff6827; }
#nice h2 .content { color: var(--main); }
#nice h2::before { content: "\\2740 "; color: var(--main); }
#nice blockquote { background: #fff9f9; }
#nice p { font-size: 15px !important; }
#nice ul li { color: #cc0000; }
#nice a:hover { color: blue; }
@media (max-width: 600px) { #nice p { color: green; } }
#nice code { color: #ff0000; }
#nice pre code { font-size: 12px; }
#nice h3 { position: fixed; }
`;

test("writes a theme template's rules onto the elements, as WeChat keeps them", () => {
  const theme = parseTemplate(MDNICE);
  const r = render("## Part\n\nText `x`.\n\n> quote\n\n- one\n\n```js\nlet a;\n```", DEFAULT_STYLE, labels, theme);
  expect(r.html).not.toMatch(/\sdata-[\w-]+=/);
  expect(r.html).toContain('<span style="color:#ff6827">Part</span>');
  expect(r.html).toMatch(/<h2 [^>]*><span style="color:#ff6827">\u2740<\/span>/); // CSS eats the space after an escape
  expect(r.html).toMatch(/<section style="[^"]*background:#fff9f9[^"]*"><p/);
  expect(r.html).toMatch(/<p style="[^"]*font-size:15px/);
  expect(r.html).toMatch(/<section style="[^"]*color:#cc0000[^"]*"><span/);
  expect(r.html).toMatch(/<code style="[^"]*color:#ff0000[^"]*">x<\/code>/);
  expect(r.html).toMatch(/<code style="[^"]*font-size:12px/);
  expect(r.html).not.toContain("green");
  expect(r.html).not.toContain("position");
  // :hover, @media and position were left out, and said so.
  expect(theme.skipped).toBe(3);
  expect(r.warnings).toContain("template");
});

test("reads a theme note's css blocks", () => {
  expect(cssOf("t.md", "# Mine\n\n```css\nh2 { color: red; }\n```\n\ntext\n\n```css\np { margin: 0; }\n```\n")).toBe("h2 { color: red; }\n\np { margin: 0; }\n");
  expect(cssOf("t.css", "h2{}")).toBe("h2{}");
});

test("draws with the template picked from the themes folder, or the note's own theme", async () => {
  const { atomd } = vaultWith(
    { "Post.md": "## Part\n\nText.", "发布主题/公众号/橙心.css": "h2 .content { color: #ff6827; }", "发布主题/公众号/notes.txt": "" },
    { "atomd.vault.queryFiles": () => ({ rows: [{ path: "发布主题/公众号/橙心.css" }, { path: "发布主题/公众号/notes.txt" }], cursor: null }) },
  );
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  await article(atomd, app, () => true);
  const themes = (await atomd.ask(app, "wechatThemes", undefined, "publish")) as { folder: string; files: { name: string; path: string }[] };
  expect(themes).toEqual({ folder: "发布主题/公众号", files: [{ name: "橙心.css", path: "发布主题/公众号/橙心.css", colors: ["#ff6827"] }] });
  await atomd.ask(app, "setWechatStyle", { template: "橙心.css" }, "publish");
  await article(atomd, app, (a) => a.html.includes("#ff6827"));
  // The note says otherwise: its own theme wins.
  atomd.metadata.set("Post.md", { frontmatter: { wechat_theme: "优雅" } } as never);
  await atomd.editorEdited(app, "Post.md");
  const a = await article(atomd, app, (a) => !a.html.includes("#ff6827"));
  expect(a.html).not.toContain("#ff6827");
  expect(a.ownTheme).toBe("elegant");
});

test("picks the cover: one of the note's images, one from the device, or the first again", async () => {
  const attached: unknown[] = [];
  const { atomd, frontmatter } = vaultWith(
    { "Post.md": "![](a.png)\n\n![](b.png)", "a.png": "", "b.png": "" },
    { "atomd.vault.attach": (d: never) => (attached.push(d), { path: "assets/cover.jpg", link: "cover.jpg", markdown: "![](cover.jpg)" }) },
  );
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  const a = await article(atomd, app, () => true);
  expect([a.cover, a.coverAuto]).toEqual(["a.png", true]);
  await atomd.ask(app, "setCover", "b.png", "publish");
  expect(frontmatter.at(-1)).toEqual({ path: "Post.md", set: { cover: "[[b.png]]" } });
  expect(await atomd.ask(app, "addCover", { name: "IMG_1.jpg", data: "AAAA", mime: "image/jpeg" }, "publish")).toBe("assets/cover.jpg");
  expect(attached).toEqual([{ to: "Post.md", name: "IMG_1.jpg", data: "AAAA", mime: "image/jpeg" }]);
  expect(frontmatter.at(-1)).toEqual({ path: "Post.md", set: { cover: "[[assets/cover.jpg]]" } });
  await atomd.ask(app, "setCover", null, "publish");
  expect(frontmatter.at(-1)).toEqual({ path: "Post.md", remove: ["cover"] });
});

test("draws every built-in theme in WeChat's inline styles", () => {
  const md = "Intro.\n\n# One\n\n## Two\n\n### Three\n\n#### Four\n\n> quote **bold** [l](https://mp.weixin.qq.com/s/x)\n\n---";
  const seen = new Set<string>();
  for (const theme of THEMES) {
    const r = render(md, { ...DEFAULT_STYLE, theme }, labels);
    expect(r.html).not.toMatch(/class=|<style|::|gradient/);
    expect(r.html).toMatch(/<h2 style="[^"]+">/);
    seen.add(r.html);
  }
  // Each looks its own.
  expect(seen.size).toBe(THEMES.length);
  expect(render("## Two", { ...DEFAULT_STYLE, theme: "geek" }, labels).html).toContain("##&nbsp;</span>Two");
  expect(render("## Two", { ...DEFAULT_STYLE, theme: "ink" }, labels).html).toMatch(/◆.*Two.*◆/);
});

test("cuts a note into 小红书 cards: a page at each ## and ---, the first # as the title", () => {
  const r = renderXhs("# Big title\n\nIntro #travel\n\n## One\n\nText.\n\n---\n\nMore <b>x</b>\n\n## Two\n\n![[a.png]]", true);
  expect(r.title).toBe("Big title");
  expect(r.blocks.join("")).not.toContain("Big title");
  const breaks = r.blocks.filter((b) => b.includes("data-break"));
  expect(breaks.length).toBe(3);
  expect(r.blocks.join("")).toContain('<span class="tag">#travel</span>');
  expect(r.blocks.join("")).toContain("&lt;b&gt;");
  expect(r.images.map((i) => i.target)).toEqual(["a.png"]);
  expect(r.text).toContain("Intro #travel");
  expect(r.text).not.toContain("<b>");
  expect(renderXhs("## One\n\nText", false).blocks.some((b) => b.includes("data-break"))).toBe(false);
});

test("shows the open note as a 小红书 post: title, text and topics, kept style", async () => {
  const { atomd, stored } = vaultWith(
    { "Trip.md": "# Trip\n\nWe went.\n\n![[cat.png]]", "cat.png": "" },
    { "atomd.vault.readMetadata": () => ({ frontmatter: { tags: ["travel", "#food"] } }) },
  );
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Trip.md");
  await atomd.ask(app, "show", "xhs", "publish");
  let d: XhsDoc | null = null;
  for (let i = 0; i < 100 && !d; i++) {
    const a = (await atomd.ask(app, "doc", undefined, "publish")) as XhsDoc | null;
    if (a?.platform === "xhs") d = a;
    else await new Promise((r) => setTimeout(r, 20));
  }
  if (!d) throw new Error("the post never showed");
  expect(d.title).toBe("Trip");
  expect(d.topics).toEqual(["travel", "food"]);
  expect(d.text).toContain("We went.");
  expect(d.text.endsWith("#travel #food")).toBe(true);
  expect(d.html).toContain("{{img:0}}");
  await atomd.ask(app, "setXhsStyle", { theme: "night", size: 99 }, "publish");
  const kept = stored.get("style/xhs") as { theme: string; size: number };
  expect(kept.theme).toBe("night");
  expect(kept.size).not.toBe(99);
});

test("opens each note on the platform picked for it last", async () => {
  const { atomd, stored } = vaultWith({ "Trip.md": "# Trip\n\nWent.", "Post.md": "# Post\n\nText." });
  using app = await open("./App.tsx", { host: atomd.host });
  const shown = async (path: string, platform: string) => {
    for (let i = 0; i < 100; i++) {
      const d = (await atomd.ask(app, "doc", undefined, "publish")) as { path: string; platform: string } | null;
      if (d?.path === path && d.platform === platform) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`${path} never showed on ${platform}`);
  };
  await atomd.editorChanged(app, "Trip.md");
  await atomd.ask(app, "pick", "xhs", "publish");
  await shown("Trip.md", "xhs");
  await atomd.editorChanged(app, "Post.md");
  await atomd.ask(app, "pick", "wechat", "publish");
  await shown("Post.md", "wechat");
  await atomd.editorChanged(app, "Trip.md");
  await shown("Trip.md", "xhs");
  expect(stored.get("platforms")).toEqual({ "Trip.md": "xhs", "Post.md": "wechat" });
});
