// How an article looks: one theme of headings and boxes, and a few knobs
// over it. Plain JSON, kept with the vault and read by the renderer alone.

export type ThemeId = "classic" | "simple" | "elegant" | "card" | "ink" | "geek" | "fresh";
export type FontId = "sans" | "serif" | "mono";

export type Style = {
  theme: ThemeId;
  /** The accent: headings, marks, links, quote bars. */
  color: string;
  font: FontId;
  /** Body text, in px. */
  size: number;
  lineHeight: number;
  /** Space between paragraphs, times the theme's. */
  gap: number;
  codeTheme: "dark" | "light";
  /** Three dots on code blocks, as a window's. */
  macDots: boolean;
  /** Links outside WeChat become numbered notes at the end (WeChat opens only its own). */
  linkNotes: boolean;
  /** Paragraphs start 2em in. */
  indent: boolean;
  justify: boolean;
  /** An image's alt text shows under it. */
  captions: boolean;
  /** A theme template of the themes folder, by file name (`橙心.css`),
   * drawn over the plain theme; null: the theme alone. */
  template: string | null;
};

export const THEMES: ThemeId[] = ["classic", "simple", "elegant", "card", "ink", "geek", "fresh"];
export const FONTS: FontId[] = ["sans", "serif", "mono"];
export const SIZES = [14, 15, 16, 17, 18];
export const LINE_HEIGHTS = [1.5, 1.65, 1.75, 1.9, 2.05];
export const GAPS = [0.75, 0.9, 1, 1.15, 1.35];

/** The accents offered; any other hex is taken as well. */
export const COLORS: { id: string; hex: string }[] = [
  { id: "blue", hex: "#0F4C81" }, // atomd-allow-color
  { id: "green", hex: "#009874" }, // atomd-allow-color
  { id: "orange", hex: "#FA5151" }, // atomd-allow-color
  { id: "yellow", hex: "#D89C00" }, // atomd-allow-color
  { id: "purple", hex: "#92617E" }, // atomd-allow-color
  { id: "sky", hex: "#3A8BD8" }, // atomd-allow-color
  { id: "rose", hex: "#B76E79" }, // atomd-allow-color
  { id: "olive", hex: "#556B2F" }, // atomd-allow-color
  { id: "graphite", hex: "#333333" }, // atomd-allow-color
  { id: "pink", hex: "#E26C8B" }, // atomd-allow-color
];

export const DEFAULT_STYLE: Style = {
  theme: "classic",
  color: "#0F4C81", // atomd-allow-color
  font: "sans",
  size: 16,
  lineHeight: 1.75,
  gap: 1,
  codeTheme: "dark",
  macDots: true,
  linkNotes: true,
  indent: false,
  justify: false,
  captions: true,
  template: null,
};

export const FONT_STACKS: Record<FontId, string> = {
  sans: `-apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif`,
  serif: `Optima-Regular, Optima, Georgia, "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", serif`,
  mono: `Menlo, Monaco, Consolas, "Courier New", "PingFang SC", "Microsoft YaHei", monospace`,
};

export const CODE_FONT = `Menlo, Monaco, Consolas, "Courier New", monospace`;

/** `s` as a style: missing or bad values from the default. */
export function readStyle(s: unknown): Style {
  const o = (s && typeof s === "object" ? s : {}) as Partial<Record<keyof Style, unknown>>;
  const pick = <T>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  const num = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const d = DEFAULT_STYLE;
  return {
    theme: pick(o.theme, THEMES, d.theme),
    color: typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : d.color,
    font: pick(o.font, FONTS, d.font),
    size: num(o.size, 12, 22, d.size),
    lineHeight: num(o.lineHeight, 1.2, 2.4, d.lineHeight),
    gap: num(o.gap, 0.5, 2, d.gap),
    codeTheme: pick(o.codeTheme, ["dark", "light"] as const, d.codeTheme),
    macDots: bool(o.macDots, d.macDots),
    linkNotes: bool(o.linkNotes, d.linkNotes),
    indent: bool(o.indent, d.indent),
    justify: bool(o.justify, d.justify),
    captions: bool(o.captions, d.captions),
    template: typeof o.template === "string" && o.template && !/[/\\]/.test(o.template) ? o.template : null,
  };
}

/** `hex` mixed with white: `amount` 0 is white, 1 the color. */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(255 - (255 - ((n >> shift) & 255)) * amount);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}
