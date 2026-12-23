// What every platform reads from a note: its properties, its images as
// vault files or links, and its cover.
import { call } from "atomd";

/** The platforms a note is published to. */
export type PlatformId = "wechat" | "xhs";
export const PLATFORMS: PlatformId[] = ["wechat", "xhs"];

export const MARKDOWN = /\.(md|markdown)$/i;

/** Where an image comes from, once resolved. */
export type Source =
  | { kind: "file"; path: string; alt: string }
  | { kind: "url"; url: string; alt: string }
  | { kind: "missing"; target: string; alt: string };

/** An image as the note writes it: its link and its alt text. */
export type ImageRef = { target: string; alt: string };

/** What a platform shows of a note, whatever else it draws. */
export type DocBase = {
  platform: PlatformId;
  path: string;
  images: Source[];
  title: string;
  cover: string | null;
  /** The cover is the note's first image, as no `cover` property picks one. */
  coverAuto: boolean;
  words: number;
};

/** A note to draw: its path, text and front matter. */
export type NoteInput = { path: string; text: string; fm: Record<string, unknown> };

/** A note drawn for a platform, and its blocks' fingerprints in order:
 * the places the preview's scroll is matched to the editor's. */
export type Drawn<D extends DocBase> = { doc: D; anchors: string[] };

export const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** A front matter link (`[[a.png]]`, `![[a.png]]`, a path) as its target. */
const linkTarget = (v: string) => v.replace(/^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/, "$1").trim();

/** `path`'s file name without `.md`. */
export const baseName = (path: string) => path.split("/").pop()!.replace(MARKDOWN, "");

/** `text`'s first letters and digits, lowercased: a block's fingerprint,
 * the same for its Markdown as shown in the editor and its HTML. */
export const fingerprint = (text: string) =>
  text.replace(/<[^>]*>/g, "").replace(/&[a-z]+;|&#\d+;/g, "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase().slice(0, 32);

const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g;

/** Characters of text: each CJK character, and each other word. */
export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  const words = text.replace(CJK, " ").match(/[A-Za-z0-9][\w'-]*/g)?.length ?? 0;
  return cjk + words;
}

/** The images of note `path`, each a vault file, a link or missing. */
export async function resolveImages(path: string, refs: ImageRef[]): Promise<Source[]> {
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
export async function coverOf(path: string, fm: Record<string, unknown>, images: Source[]): Promise<{ cover: string | null; coverAuto: boolean }> {
  const written = str(fm.cover);
  if (written && !/^https?:/i.test(written)) {
    const { links } = await call("atomd.vault.resolveLinks", { from: path, links: [linkTarget(written)] });
    if (links[0]?.path) return { cover: links[0].path, coverAuto: false };
  }
  const first = images.find((i): i is Extract<Source, { kind: "file" }> => i.kind === "file");
  return { cover: first?.path ?? null, coverAuto: true };
}
