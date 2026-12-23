// The cards' CSS: a 360 × 480 page (3:4, drawn three times as large when
// saved), its paper, ink and headings by theme, and the knobs over them.
// The cards show in a web view of the plugin's, so this is plain CSS.
import type { XhsStyle, XhsThemeId } from "./style";

type Paper = {
  paper: string;
  ink: string;
  muted: string;
  /** Code and table lines. */
  code: string;
  rule: string;
  /** Bold text; the accent when null. */
  strong: string | null;
  dark?: boolean;
};

const PAPERS: Record<XhsThemeId, Paper> = {
  plain: { paper: "#ffffff", ink: "#222222", muted: "#9a9a9a", code: "#f4f4f5", rule: "#ececec", strong: "#111111" }, // atomd-allow-color
  cream: { paper: "#fbf5ec", ink: "#3b2f25", muted: "#a39382", code: "#f2e9da", rule: "#e8dcc8", strong: null }, // atomd-allow-color
  notebook: { paper: "#fffdf6", ink: "#2b2b2b", muted: "#a8a293", code: "#f3efe2", rule: "#e8e2d0", strong: "#1a1a1a" }, // atomd-allow-color
  night: { paper: "#1c1d21", ink: "#e7e5e0", muted: "#7d7f86", code: "#2a2c31", rule: "#34363c", strong: "#ffffff", dark: true }, // atomd-allow-color
  magazine: { paper: "#f3efe6", ink: "#1e1e1e", muted: "#8c8577", code: "#e9e3d6", rule: "#d9d1c0", strong: "#000000" }, // atomd-allow-color
};

export const XHS_FONT_STACKS = {
  sans: `-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", sans-serif`,
  serif: `"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", Georgia, serif`,
};
const MONO = `Menlo, Monaco, Consolas, monospace`;

/** The paper of theme `id`, for the panel's small cards. */
export const paperOf = (id: XhsThemeId) => PAPERS[id];

/** Each theme's own headings and cover. */
function themed(id: XhsThemeId, a: string, p: Paper): string {
  switch (id) {
    case "plain":
      return `
.body h2{border-left:4px solid ${a};padding-left:.55em}
.cover h1::before{content:"";display:block;width:36px;height:5px;border-radius:3px;background:${a};margin-bottom:20px}`;
    case "cream":
      return `
.body h2 span.h{background:linear-gradient(transparent 58%,${a}38 58%);padding:0 .1em}
.cover h1 span.h{background:linear-gradient(transparent 60%,${a}40 60%)}`;
    case "notebook":
      return `
.card:not(.photo){background-image:linear-gradient(90deg,transparent 18px,${a}55 18px,${a}55 19.5px,transparent 19.5px),repeating-linear-gradient(transparent 0,transparent calc(var(--lh) - 1px),${p.rule} calc(var(--lh) - 1px),${p.rule} var(--lh));background-position:0 0,0 var(--top)}
.body h2{color:${a}}
.cover h1{color:${p.ink}}
.cover h1::after{content:"";display:block;width:56px;height:3px;background:${a};margin-top:16px}`;
    case "night":
      return `
.body h2{color:${a}}
.body h2::before{content:"● ";font-size:.6em;vertical-align:.2em}
.cover h1{color:#ffffff}
.cover .sub{color:${a}}`; // atomd-allow-color
    case "magazine":
      return `
.body h2,.cover h1{font-family:${XHS_FONT_STACKS.serif}}
.body h2{border-top:2px solid ${p.ink};padding-top:.35em;letter-spacing:.04em}
.cover .body{justify-content:flex-end;padding-bottom:28px}
.cover h1{font-size:40px;line-height:1.15}
.cover::before{content:"";position:absolute;left:28px;right:28px;top:30px;height:6px;background:${a}}`;
  }
}

/** The cards' CSS for style `s`, `template` (the user's CSS) drawn over it. */
export function cardCss(s: XhsStyle, template: string | null): string {
  const p = PAPERS[s.theme];
  const a = s.color;
  const lh = Math.round(s.size * s.lineHeight * 10) / 10;
  return `
.card{--lh:${lh}px;--top:34px;position:relative;width:360px;height:480px;box-sizing:border-box;overflow:hidden;background:${p.paper};color:${p.ink};font-family:${XHS_FONT_STACKS[s.font]};font-size:${s.size}px;line-height:${lh}px;-webkit-font-smoothing:antialiased;word-break:break-word;overflow-wrap:break-word}
.card .body{position:absolute;top:34px;left:28px;right:28px;bottom:46px;overflow:hidden}
.card .foot{position:absolute;left:28px;right:28px;bottom:16px;height:16px;display:flex;justify-content:space-between;align-items:center;font-size:11px;line-height:16px;color:${p.muted};letter-spacing:.04em}
.body>*{margin:0 0 calc(var(--lh) * .5)}
.body h2{font-size:1.25em;line-height:1.4;font-weight:700;margin:calc(var(--lh) * .2) 0 calc(var(--lh) * .5)}
.body h3{font-size:1.1em;line-height:1.45;font-weight:700}
.body h4,.body h5,.body h6{font-size:1em;font-weight:700}
.body ul,.body ol{padding-left:1.3em}
.body li{margin:.15em 0}
.body li::marker{color:${a}}
.body blockquote{margin-left:0;margin-right:0;padding:.45em .8em;border-left:3px solid ${a};background:${a}12;border-radius:0 8px 8px 0}
.body blockquote>*{margin:0}
.body .callout-title{font-weight:700;color:${a}}
.body pre{font-family:${MONO};font-size:.8em;line-height:1.55;background:${p.code};padding:.7em .8em;border-radius:8px;white-space:pre-wrap;word-break:break-all}
.body code{font-family:${MONO};font-size:.86em;background:${p.code};padding:.05em .3em;border-radius:4px}
.body pre code{background:none;padding:0;font-size:1em}
.body mark{background:linear-gradient(transparent 55%,${a}40 55%);color:inherit}
.body strong{color:${p.strong ?? a}}
.body a,.body .tag{color:${a};text-decoration:none}
.body img{display:block;max-width:100%;max-height:300px;margin:0 auto;border-radius:8px}
.body table{border-collapse:collapse;font-size:.85em;width:100%}
.body th,.body td{border:1px solid ${p.rule};padding:.3em .5em;text-align:left}
.cover .body{display:flex;flex-direction:column;justify-content:center}
.cover h1{font-size:32px;line-height:1.3;font-weight:800;margin:0 0 14px;letter-spacing:.02em}
.cover .sub{font-size:15px;line-height:1.6;color:${p.muted}}
.card.photo .body{top:0;left:0;right:0;bottom:0}
.card.photo img{width:100%;height:100%;max-height:none;object-fit:cover;border-radius:0}
${themed(s.theme, a, p)}
${template ?? ""}`;
}
