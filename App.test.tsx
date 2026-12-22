import { expect, open, test } from "nsh/test";
import { fakeAtomd } from "atomd/test";
import en from "./i18n/en.json";
import type { Article, PublishResult } from "./App";
import { render } from "./src/render";
import { DEFAULT_STYLE } from "./src/style";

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

function vaultWith(files: Record<string, string>) {
  const stored = new Map<string, unknown>();
  const frontmatter: { path: string; set: Record<string, unknown>; remove?: string[] }[] = [];
  const atomd = fakeAtomd(files, {
    pluginId: "wechat",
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
    } as never,
  });
  return { atomd, stored, frontmatter };
}

const article = async (atomd: ReturnType<typeof fakeAtomd>, app: Parameters<typeof atomd.ask>[0], until: (a: Article) => boolean) => {
  for (let i = 0; i < 100; i++) {
    const a = (await atomd.ask(app, "article", undefined, "article")) as Article | null;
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
  await atomd.ask(app, "setStyle", { color: "#07C160", size: 99 }, "article");
  const kept = stored.get("style") as { color: string; size: number };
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
  await atomd.ask(app, "setMeta", { title: " New ", digest: "" }, "article");
  expect(frontmatter).toEqual([{ path: "Post.md", set: { title: "New" }, remove: ["digest"] }]);
});

test("asks for an account before it publishes", async () => {
  const { atomd } = vaultWith({ "Post.md": "Text." });
  using app = await open("./App.tsx", { host: atomd.host });
  await atomd.editorChanged(app, "Post.md");
  expect(await atomd.ask(app, "hasAccount", undefined, "article")).toBe(false);
  const r = (await atomd.ask(app, "publish", undefined, "article")) as PublishResult;
  expect(r).toEqual({ ok: false, error: "account" });
});
