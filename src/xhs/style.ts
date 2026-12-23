// How 小红书 cards look: a theme (paper, ink, headings), and a few knobs
// over it. Plain JSON, kept with the vault.

export type XhsThemeId = "plain" | "cream" | "notebook" | "night" | "magazine";
export type XhsFont = "sans" | "serif";

export type XhsStyle = {
  theme: XhsThemeId;
  /** The accent: headings, marks, the cover's decoration. */
  color: string;
  font: XhsFont;
  /** Body text on a 360 × 480 card, in px. */
  size: number;
  lineHeight: number;
  /** A `##` heading starts a new card. */
  pageByH2: boolean;
  /** Each card says its number. */
  pageNumbers: boolean;
  /** At the foot of each card (`@your name`). */
  signature: string;
  /** A template of the themes folder (`小红书/奶茶.css`), drawn over the
   * theme; null: the theme alone. */
  template: string | null;
};

export const XHS_THEMES: XhsThemeId[] = ["plain", "cream", "notebook", "night", "magazine"];
export const XHS_FONTS: XhsFont[] = ["sans", "serif"];
export const XHS_SIZES = [14, 15, 16, 17, 18, 20];
export const XHS_LINE_HEIGHTS = [1.5, 1.65, 1.8, 1.95];

/** The accents offered; any other hex is taken as well. */
export const XHS_COLORS: { id: string; hex: string }[] = [
  { id: "red", hex: "#FF2442" }, // atomd-allow-color
  { id: "orange", hex: "#F28C28" }, // atomd-allow-color
  { id: "green", hex: "#2BA471" }, // atomd-allow-color
  { id: "blue", hex: "#3A7BD5" }, // atomd-allow-color
  { id: "purple", hex: "#8E6CC6" }, // atomd-allow-color
  { id: "pink", hex: "#E86A92" }, // atomd-allow-color
  { id: "brown", hex: "#A0703C" }, // atomd-allow-color
  { id: "graphite", hex: "#333333" }, // atomd-allow-color
];

export const DEFAULT_XHS_STYLE: XhsStyle = {
  theme: "cream",
  color: "#FF2442", // atomd-allow-color
  font: "sans",
  size: 16,
  lineHeight: 1.8,
  pageByH2: true,
  pageNumbers: true,
  signature: "",
  template: null,
};

/** `s` as a style: missing or bad values from the default. */
export function readXhsStyle(s: unknown): XhsStyle {
  const o = (s && typeof s === "object" ? s : {}) as Partial<Record<keyof XhsStyle, unknown>>;
  const pick = <T>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  const num = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const d = DEFAULT_XHS_STYLE;
  return {
    theme: pick(o.theme, XHS_THEMES, d.theme),
    color: typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : d.color,
    font: pick(o.font, XHS_FONTS, d.font),
    size: num(o.size, 12, 24, d.size),
    lineHeight: num(o.lineHeight, 1.2, 2.4, d.lineHeight),
    pageByH2: bool(o.pageByH2, d.pageByH2),
    pageNumbers: bool(o.pageNumbers, d.pageNumbers),
    signature: typeof o.signature === "string" ? o.signature.slice(0, 40) : d.signature,
    template: typeof o.template === "string" && o.template && !/[/\\]/.test(o.template) ? o.template : null,
  };
}
