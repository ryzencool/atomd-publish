// The built-in themes: how each draws headings, quote boxes, bold, links
// and rules, in the accent `a` the user picked. Inline styles only, as
// WeChat keeps them (no classes, no pseudo-elements, no gradients).
import type { ThemeId } from "./style";
import { tint } from "./style";

export type Css = Record<string, string | number | null | undefined | false>;

export const px = (n: number) => `${Math.round(n)}px`;

export type Look = {
  /** Body text. */
  text: string;
  /** Heading `depth` (1 to 4; deeper ones as 4) over `base` (its size,
   * weight and text color); `g` is the space between paragraphs. */
  heading(depth: number, base: Css, a: string, g: number): Css;
  /** The heading's text with an ornament or a prefix around it. */
  dress?(depth: number, inner: string, a: string): string;
  /** A quote or callout box, in accent `a` (a callout's own color). */
  box(a: string, g: number): Css;
  /** Bold text. */
  strong(a: string, text: string): Css;
  /** A link's color. */
  link(a: string): string;
  /** A rule's line. */
  rule(a: string): string;
};

const span = (style: Css, text: string) =>
  `<span style="${Object.entries(style)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== "")
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`)
    .join(";")}">${text}</span>`;

const WHITE = "#ffffff"; // atomd-allow-color
const GREY = "#666666"; // atomd-allow-color

export const LOOKS: Record<ThemeId, Look> = {
  // Centered headings: underlined, a filled tag, a bar, the accent.
  classic: {
    text: "#3f3f3f", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, display: "table", margin: `${px(g * 2)} auto ${px(g)}`, padding: "0 1em 6px", borderBottom: `2px solid ${a}`, textAlign: "center" },
        { ...base, display: "table", margin: `${px(g * 2.4)} auto ${px(g * 1.2)}`, padding: "2px 0.6em", background: a, color: WHITE, borderRadius: "4px", textAlign: "center" },
        { ...base, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, paddingLeft: "10px", borderLeft: `4px solid ${a}` },
        { ...base, margin: `${px(g * 1.4)} 0 ${px(g * 0.6)}`, color: a },
      ][Math.min(d, 4)],
    box: (a, g) => ({ margin: `0 0 ${px(g)}`, padding: "12px 16px", background: tint(a, 0.06), borderLeft: `4px solid ${a}`, borderRadius: "6px" }),
    strong: (a) => ({ fontWeight: "bold", color: a }),
    link: (a) => a,
    rule: (a) => tint(a, 0.3),
  },
  // Almost nothing: bold headings, grey quote bars, WeChat's link blue.
  simple: {
    text: "#333333", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, margin: `${px(g * 2)} 0 ${px(g)}` },
        { ...base, margin: `${px(g * 1.8)} 0 ${px(g * 0.8)}`, color: a },
        { ...base, margin: `${px(g * 1.4)} 0 ${px(g * 0.6)}` },
        { ...base, margin: `${px(g * 1.2)} 0 ${px(g * 0.5)}`, color: GREY },
      ][Math.min(d, 4)],
    box: (_a, g) => ({ margin: `0 0 ${px(g)}`, padding: "2px 0 2px 14px", borderLeft: "3px solid #dddddd" }), // atomd-allow-color
    strong: (_a, text) => ({ fontWeight: "bold", color: text }),
    link: () => "#576b95", // atomd-allow-color
    rule: () => "#e5e5e5", // atomd-allow-color
  },
  // Light weights, wide spacing, thin lines.
  elegant: {
    text: "#3f3f3f", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, fontWeight: 600, letterSpacing: "0.15em", color: a, textAlign: "center", margin: `${px(g * 2)} 0 ${px(g * 1.2)}`, paddingBottom: "8px", borderBottom: `1px solid ${tint(a, 0.35)}` },
        { ...base, fontWeight: 600, display: "table", margin: `${px(g * 2.2)} auto ${px(g * 1.1)}`, padding: "4px 1em", color: a, borderTop: `1px solid ${a}`, borderBottom: `1px solid ${a}`, textAlign: "center" },
        { ...base, fontWeight: 600, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, color: a },
        { ...base, fontWeight: 600, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: "#555555" }, // atomd-allow-color
      ][Math.min(d, 4)],
    box: (a, g) => ({ margin: `0 0 ${px(g)}`, padding: "14px 18px", background: tint(a, 0.05), borderLeft: `3px solid ${tint(a, 0.5)}`, borderRadius: "8px" }),
    strong: (a) => ({ fontWeight: "bold", color: a }),
    link: (a) => a,
    rule: (a) => tint(a, 0.3),
  },
  // Filled banners and soft cards.
  card: {
    text: "#3f3f3f", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, margin: `${px(g * 2)} 0 ${px(g)}`, padding: "10px 14px", background: tint(a, 0.1), color: a, borderRadius: "10px", textAlign: "center" },
        { ...base, margin: `${px(g * 2)} 0 ${px(g)}`, padding: "8px 14px", background: a, color: WHITE, borderRadius: "10px" },
        { ...base, display: "table", margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, padding: "3px 12px", background: tint(a, 0.12), color: a, borderRadius: "6px" },
        { ...base, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: a },
      ][Math.min(d, 4)],
    box: (a, g) => ({ margin: `0 0 ${px(g)}`, padding: "14px 16px", background: tint(a, 0.04), border: `1px solid ${tint(a, 0.22)}`, borderRadius: "12px" }),
    strong: (a) => ({ fontWeight: "bold", color: a }),
    link: (a) => a,
    rule: (a) => tint(a, 0.25),
  },
  // A classical page: serif-like spacing, diamonds, dashed and double lines.
  ink: {
    text: "#3a3a3a", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, fontWeight: 600, letterSpacing: "0.25em", textAlign: "center", margin: `${px(g * 2)} 0 ${px(g * 1.2)}`, padding: "10px 0", borderTop: `3px double ${tint(a, 0.6)}`, borderBottom: `3px double ${tint(a, 0.6)}` },
        { ...base, fontWeight: 600, letterSpacing: "0.2em", textAlign: "center", margin: `${px(g * 2.2)} 0 ${px(g * 1.1)}` },
        { ...base, fontWeight: 600, display: "table", margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}`, paddingBottom: "3px", color: a, borderBottom: `1px dashed ${tint(a, 0.55)}` },
        { ...base, fontWeight: 600, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: GREY },
      ][Math.min(d, 4)],
    dress: (d, inner, a) => (d === 2 ? `${span({ color: tint(a, 0.7), fontSize: "0.6em", letterSpacing: 0 }, "◆&nbsp;&nbsp;")}${inner}${span({ color: tint(a, 0.7), fontSize: "0.6em", letterSpacing: 0 }, "&nbsp;&nbsp;◆")}` : inner),
    box: (a, g) => ({ margin: `${px(g * 0.5)} 0 ${px(g * 1.5)}`, padding: "12px 20px", color: GREY, borderTop: `1px solid ${tint(a, 0.35)}`, borderBottom: `1px solid ${tint(a, 0.35)}` }),
    strong: (a) => ({ fontWeight: "bold", color: a }),
    link: (a) => a,
    rule: (a) => tint(a, 0.4),
  },
  // Markdown as written: # marks, GitHub's greys, highlighted bold.
  geek: {
    text: "#24292f", // atomd-allow-color
    heading: (d, base, _a, g) =>
      [
        {},
        { ...base, margin: `${px(g * 2)} 0 ${px(g)}`, paddingBottom: "8px", borderBottom: "1px solid #eaecef" }, // atomd-allow-color
        { ...base, margin: `${px(g * 2)} 0 ${px(g)}`, paddingBottom: "6px", borderBottom: "1px solid #eaecef" }, // atomd-allow-color
        { ...base, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}` },
        { ...base, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: "#57606a" }, // atomd-allow-color
      ][Math.min(d, 4)],
    dress: (d, inner, a) => `${span({ color: a, fontFamily: "Menlo, Monaco, Consolas, monospace" }, `${"#".repeat(Math.min(d, 4))}&nbsp;`)}${inner}`, // atomd-allow-font
    box: (a, g) => ({ margin: `0 0 ${px(g)}`, padding: "10px 16px", color: "#57606a", background: "#f6f8fa", borderLeft: `4px solid ${tint(a, 0.6)}` }), // atomd-allow-color
    strong: (a, text) => ({ fontWeight: "bold", color: text, background: tint(a, 0.16), padding: "0 2px" }),
    link: (a) => a,
    rule: () => "#eaecef", // atomd-allow-color
  },
  // Round pills and dots, light tints.
  fresh: {
    text: "#3f3f3f", // atomd-allow-color
    heading: (d, base, a, g) =>
      [
        {},
        { ...base, display: "table", margin: `${px(g * 2)} auto ${px(g)}`, padding: "0 0.5em 4px", color: a, borderBottom: `4px solid ${tint(a, 0.3)}`, textAlign: "center" },
        { ...base, display: "table", margin: `${px(g * 2.2)} auto ${px(g * 1.1)}`, padding: "5px 20px", color: a, border: `1px solid ${tint(a, 0.55)}`, borderRadius: "999px", textAlign: "center" },
        { ...base, margin: `${px(g * 1.6)} 0 ${px(g * 0.7)}` },
        { ...base, margin: `${px(g * 1.3)} 0 ${px(g * 0.5)}`, color: a },
      ][Math.min(d, 4)],
    dress: (d, inner, a) => (d === 3 ? `${span({ color: a, fontSize: "0.7em" }, "●&nbsp;")}${inner}` : inner),
    box: (a, g) => ({ margin: `0 0 ${px(g)}`, padding: "14px 16px", background: tint(a, 0.07), borderRadius: "14px" }),
    strong: (a) => ({ fontWeight: "bold", color: a }),
    link: (a) => a,
    rule: (a) => tint(a, 0.35),
  },
};
