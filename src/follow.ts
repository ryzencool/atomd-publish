// The preview follows the editor's scroll, and the editor the preview's.
// The editor's blocks are matched to the preview's (`anchors`, their
// fingerprints) in order: [editor position, preview block]. Between two the
// scroll is interpolated, so a long list (one block there, an item per
// block here) still moves smoothly. Made when first needed after a render
// or an edit.
import { call, panel } from "atomd";
import { fingerprint } from "./note";

let anchors: string[] = [];
let pairs: [number, number][] | null = null;
let docEnd = 0;
/** When the preview last led: the editor's echo of it is not sent back. */
let previewLed = 0;

/** A new render: its blocks' fingerprints, in order. */
export function setAnchors(next: string[]) {
  anchors = next;
  pairs = null;
}

/** An edit: the editor's blocks moved. */
export function edited() {
  pairs = null;
}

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

/** Interpolates `x` along `ps` from side `a` to side `b` (0: editor, 1: preview). */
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

/** The editor shows `from`..`to` of note `path`: the preview scrolls there,
 * to block `scroll` (a fraction in between; -1 the top, the count the end). */
export async function follow(path: string, from: number, to: number) {
  if (Date.now() - previewLed < 350) return;
  const ps = await pairsOf(path);
  const blocks = anchors.length;
  // At the very top or bottom, the preview's too.
  const at = from <= 1 ? -1 : to >= docEnd - 1 ? blocks : along(ps, from, 0, 1, [docEnd, blocks]);
  panel.post({ scroll: at });
}

/** A note just shown: the preview starts where its editor is. */
export async function followNow(path: string) {
  const r = await call("atomd.editor.getVisibleRange", { path }).catch(() => null);
  if (r) await follow(path, r.from, r.to);
}

/** The preview of note `path` scrolled to block `at`: the editor follows. */
export async function lead(path: string, at: number) {
  previewLed = Date.now();
  const ps = await pairsOf(path);
  const pos = at < 0 ? 0 : Math.round(along(ps, at, 1, 0, [docEnd, anchors.length]));
  await call("atomd.editor.scrollTo", { path, pos: Math.max(0, Math.min(pos, Math.max(0, docEnd - 1))) }).catch(() => {});
}
