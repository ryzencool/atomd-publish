/** @jsxImportSource nsh */
// The 小红书 cards in a web view (ui/xhs-page.ts): a note's cards shown,
// and saved as 1080 × 1440 pictures.
import { WebView, effect, signal } from "nsh";
import type { WebViewRef } from "nsh";

import type { XhsDoc } from "../App";
import { attr } from "../src/markdown";
import { dataUrl } from "./parts";
import { CARDS_PAGE, SLICE } from "./xhs-page";

/** What the page needs of `d`: images as keys the page is sent the data of. */
function pageDoc(d: XhsDoc) {
  const html = d.html.replace(/src="\{\{img:(\d+)\}\}"/g, (_, n: string) => {
    const s = d.images[Number(n)];
    return s?.kind === "url" ? `src="${attr(s.url)}"` : s?.kind === "file" ? `data-k="${attr(s.path)}"` : `data-k="missing-${n}"`;
  });
  return { html, css: d.css, title: d.title, sub: d.sub, photoCover: d.photoCover, coverKey: d.cover, signature: d.signature, pageNumbers: d.pageNumbers };
}

/** The vault pictures `d` shows: its images, and its cover. */
const filesOf = (d: XhsDoc) => [...new Set([...d.images.flatMap((s) => (s.kind === "file" ? [s.path] : [])), ...(d.cover ? [d.cover] : [])])];

/** Saves card after card of `d` as PNG data URLs, laid out in `web`: a
 * `Cards` view, which sends the page `d`'s pictures. */
export async function pictures(web: WebViewRef, d: XhsDoc, say?: (done: number, count: number) => void): Promise<string[]> {
  // Set here, so the cards are `d`'s, whatever the view showed a moment ago.
  await web.evaluate(`window.__set(${JSON.stringify(pageDoc(d))});true`);
  const { value: count } = await web.evaluate("window.__ready()", { timeout: 20000 });
  const n = typeof count === "number" ? count : 0;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    say?.(i + 1, n);
    const { value: size } = await web.evaluate(`window.__png(${i})`, { timeout: 30000 });
    let png = "";
    for (let from = 0; from < Number(size); from += SLICE) {
      png += String((await web.evaluate(`window.__chunk(${from},${SLICE})`)).value);
    }
    out.push(png);
  }
  return out;
}

/** The cards of `doc()` in a web view. `onReady` gets the view once its
 * page has loaded; `onScroll`, where its reader scrolled to (a block);
 * `onCount`, how many cards there are now. */
export function Cards(props: {
  doc: () => XhsDoc | null | undefined;
  onReady?: (web: WebViewRef) => void;
  onScroll?: (at: number) => void;
  onCount?: (n: number) => void;
  class?: string;
  testID?: string;
}) {
  let web: WebViewRef | null = null;
  const ready = signal(false);
  const sent = new Set<string>();

  effect(() => {
    const d = props.doc();
    if (!ready() || !web || !d) return;
    web.injectJavaScript(`window.__set(${JSON.stringify(pageDoc(d))});true;`);
    for (const path of filesOf(d)) {
      if (sent.has(path)) continue;
      sent.add(path);
      void dataUrl(path).then((u) => u && web?.injectJavaScript(`window.__img(${JSON.stringify(path)},${JSON.stringify(u)});true;`));
    }
  });

  return (
    <WebView
      class={props.class ?? "flex-1"}
      html={CARDS_PAGE}
      ref={(r: WebViewRef) => {
        web = r;
        ready.set(false);
        sent.clear();
      }}
      onLoad={() => {
        ready.set(true);
        if (web) props.onReady?.(web);
      }}
      onMessage={(e) => {
        try {
          const m = JSON.parse(e.data) as { scroll?: unknown; cards?: unknown };
          if (typeof m.scroll === "number") props.onScroll?.(m.scroll);
          if (typeof m.cards === "number") props.onCount?.(m.cards);
        } catch {
          // Not ours.
        }
      }}
      testID={props.testID}
    />
  );
}
