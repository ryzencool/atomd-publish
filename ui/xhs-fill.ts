// Scripts the fill tab runs in 小红书's creator page (creator.xiaohongshu.com,
// signed in by the user in the tab). They fill an image post as a person
// would and never press 发布: the user looks it over and publishes.
// What the page is made of (its fields and editor) is found here alone, so
// a change of the page is mended in this file.

/** The creator page's address for a new image post. */
export const CREATOR = "https://creator.xiaohongshu.com/publish/publish?source=official&from=menu&target=image";

/** The hosts the tab may show: the creator page and its sign-in. */
export const XHS_HOSTS = ["*.xiaohongshu.com", "xiaohongshu.com"];

/** A Safari of macOS: the page serves its full editor to it. */
export const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** Picture `i` is handed to the page a slice at a time (a script is at most
 * 1 MiB); `reset` first empties what an earlier fill left. */
export const reset = "window.__up = []; true";
export const push = (i: number, part: string) =>
  `(window.__up[${i}] = (window.__up[${i}] || "") + ${JSON.stringify(part)}, window.__up[${i}].length)`;

/** What filling did: the pictures the page took, the title and the text it
 * shows, the topics picked from the page's list (the others stay text), or
 * the step it stopped at. */
export type FillResult = { ok: boolean; step?: "tab" | "upload" | "title" | "text"; pictures?: string; title?: string; text?: string; topics?: number };

/** Fills the post: the pictures handed over (`window.__up`), `title`,
 * `text`, and `topics` typed as #topic and picked from the list the
 * page offers, as a person adds them. */
export function fill(title: string, text: string, topics: string[]): string {
  return `(async () => {
  const title = ${JSON.stringify(title)};
  const text = ${JSON.stringify(text)};
  const topics = ${JSON.stringify(topics)};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (e) => !!e && e.getClientRects().length > 0;
  const byText = (t) => {
    const all = [...document.querySelectorAll("body *")].filter((e) => visible(e) && (e.textContent || "").trim() === t);
    return all.filter((e) => !all.some((o) => o !== e && e.contains(o)))[0] || null;
  };
  const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(200); } return null; };
  const counter = () => [...document.querySelectorAll("body *")]
    .filter((e) => e.children.length === 0 && visible(e) && /^\\s*\\d+\\s*\\/\\s*18\\s*$/.test(e.textContent || ""))
    .map((e) => e.textContent.trim())[0] || "";

  const tab = byText("上传图文");
  if (tab) { tab.click(); await sleep(800); }
  const input = await waitFor(() => [...document.querySelectorAll("input[type=file]")].find((e) => /jpe?g|png/i.test(e.accept) && e.multiple), 8000);
  if (!input) return { ok: false, step: "tab" };
  const files = new DataTransfer();
  const images = window.__up || [];
  for (let i = 0; i < images.length; i++) {
    const blob = await (await fetch(images[i])).blob();
    files.items.add(new File([blob], String(i + 1).padStart(2, "0") + ".png", { type: "image/png" }));
  }
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  window.__up = [];

  const titleInput = await waitFor(() => [...document.querySelectorAll("input")].find((e) => visible(e) && /标题/.test(e.placeholder || "")), 30000);
  if (!titleInput) return { ok: false, step: "upload" };
  await sleep(600);
  titleInput.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(titleInput, title);
  titleInput.dispatchEvent(new Event("input", { bubbles: true }));
  titleInput.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(200);

  const editor = [...document.querySelectorAll("[contenteditable=true]")].filter(visible).pop();
  if (!editor) return { ok: false, step: "text", pictures: counter(), title: titleInput.value };
  editor.focus();
  const sel = getSelection(); sel.selectAllChildren(editor); sel.collapseToEnd();
  if (text) document.execCommand("insertText", false, text);
  await sleep(300);
  if (text && !(editor.innerText || "").includes(text.slice(0, 8))) {
    const paste = new DataTransfer(); paste.setData("text/plain", text);
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: paste, bubbles: true, cancelable: true }));
    await sleep(300);
  }
  const shown = editor.innerText || "";
  const typed = !text || shown.includes(text.slice(0, 8));

  // A topic is typed as #topic; the page lists matching topics under the
  // editor, and the one picked becomes a topic (a link), not text.
  const list = () => {
    const box = document.querySelector("#creator-editor-topic-container");
    const items = box && visible(box) ? [...box.querySelectorAll(".item")].filter(visible) : [];
    return items.length ? items : null;
  };
  const press = (e) => {
    for (const type of ["mousedown", "mouseup", "click"]) e.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
  };
  let picked = 0;
  if (typed && topics.length) {
    document.execCommand("insertText", false, text ? "\\n" : "");
    for (const topic of topics) {
      sel.selectAllChildren(editor); sel.collapseToEnd();
      document.execCommand("insertText", false, "#");
      await sleep(250);
      document.execCommand("insertText", false, topic);
      const items = await waitFor(list, 2500);
      const name = (e) => (e.textContent || "").trim().replace(/^#/, "");
      const item = items && (items.find((e) => name(e).split(/\\s/)[0] === topic) || items[0]);
      if (item) { press(item); picked++; await sleep(400); }
      sel.selectAllChildren(editor); sel.collapseToEnd();
      document.execCommand("insertText", false, " ");
    }
  }

  await waitFor(() => counter() === images.length + "/18" || counter().startsWith(images.length + "/"), 20000);
  return { ok: typed, step: typed ? undefined : "text", pictures: counter(), title: titleInput.value, text: shown.slice(0, 40), topics: picked };
})()`;
}
