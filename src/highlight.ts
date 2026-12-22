// Code blocks as WeChat keeps them: colors written on each span (it drops
// classes), spaces as &nbsp; and lines as <br> (its editor folds both).

import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const LANGUAGES = {
  bash, c, cpp, csharp, css, diff, dockerfile, go, ini, java, javascript, json, kotlin,
  markdown, php, python, ruby, rust, sql, swift, typescript, xml, yaml,
};
for (const [name, lang] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, lang);
hljs.registerAliases(["sh", "shell", "zsh", "console"], { languageName: "bash" });
hljs.registerAliases(["toml"], { languageName: "ini" });
hljs.registerAliases(["html", "svg", "vue"], { languageName: "xml" });
hljs.registerAliases(["js", "jsx", "mjs"], { languageName: "javascript" });
hljs.registerAliases(["ts", "tsx"], { languageName: "typescript" });
hljs.registerAliases(["py"], { languageName: "python" });
hljs.registerAliases(["rs"], { languageName: "rust" });
hljs.registerAliases(["yml"], { languageName: "yaml" });
hljs.registerAliases(["md"], { languageName: "markdown" });
hljs.registerAliases(["kt"], { languageName: "kotlin" });
hljs.registerAliases(["cs"], { languageName: "csharp" });
hljs.registerAliases(["c++", "h", "hpp"], { languageName: "cpp" });

type Palette = { bg: string; text: string; muted: string; colors: Record<string, string> };

// GitHub's dark and light palettes, by highlight.js scope.
export const CODE_THEMES: Record<"dark" | "light", Palette> = {
  dark: {
    bg: "#0d1117", // atomd-allow-color
    text: "#c9d1d9", // atomd-allow-color
    muted: "#8b949e", // atomd-allow-color
    colors: {
      keyword: "#ff7b72", "doctag": "#ff7b72", "template-tag": "#ff7b72", "template-variable": "#ff7b72", // atomd-allow-color
      type: "#ff7b72", "variable.language": "#ff7b72", // atomd-allow-color
      title: "#d2a8ff", "title.class": "#d2a8ff", "title.function": "#d2a8ff", // atomd-allow-color
      attr: "#79c0ff", attribute: "#79c0ff", literal: "#79c0ff", meta: "#79c0ff", number: "#79c0ff", // atomd-allow-color
      operator: "#79c0ff", variable: "#79c0ff", "selector-attr": "#79c0ff", "selector-class": "#79c0ff", // atomd-allow-color
      "selector-id": "#79c0ff", regexp: "#a5d6ff", string: "#a5d6ff", built_in: "#ffa657", symbol: "#ffa657", // atomd-allow-color
      comment: "#8b949e", code: "#8b949e", formula: "#8b949e", name: "#7ee787", quote: "#7ee787", // atomd-allow-color
      "selector-tag": "#7ee787", "selector-pseudo": "#7ee787", subst: "#c9d1d9", section: "#1f6feb", // atomd-allow-color
      bullet: "#f2cc60", addition: "#aff5b4", deletion: "#ffdcd7", params: "#c9d1d9", // atomd-allow-color
    },
  },
  light: {
    bg: "#f6f8fa", // atomd-allow-color
    text: "#24292e", // atomd-allow-color
    muted: "#6a737d", // atomd-allow-color
    colors: {
      keyword: "#d73a49", "doctag": "#d73a49", "template-tag": "#d73a49", "template-variable": "#d73a49", // atomd-allow-color
      type: "#d73a49", "variable.language": "#d73a49", // atomd-allow-color
      title: "#6f42c1", "title.class": "#6f42c1", "title.function": "#6f42c1", // atomd-allow-color
      attr: "#005cc5", attribute: "#005cc5", literal: "#005cc5", meta: "#005cc5", number: "#005cc5", // atomd-allow-color
      operator: "#005cc5", variable: "#005cc5", "selector-attr": "#005cc5", "selector-class": "#005cc5", // atomd-allow-color
      "selector-id": "#005cc5", regexp: "#032f62", string: "#032f62", built_in: "#e36209", symbol: "#e36209", // atomd-allow-color
      comment: "#6a737d", code: "#6a737d", formula: "#6a737d", name: "#22863a", quote: "#22863a", // atomd-allow-color
      "selector-tag": "#22863a", "selector-pseudo": "#22863a", subst: "#24292e", section: "#005cc5", // atomd-allow-color
      bullet: "#735c0f", addition: "#22863a", deletion: "#b31d28", params: "#24292e", // atomd-allow-color
    },
  },
};

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The scope of a highlight.js class list (`hljs-title function_` → `title.function`). */
function scopeOf(classes: string): string {
  const parts = classes.split(/\s+/).filter(Boolean);
  const first = (parts[0] ?? "").replace(/^hljs-/, "");
  const sub = parts.slice(1).map((p) => p.replace(/_+$/, "")).filter(Boolean)[0];
  return sub ? `${first}.${sub}` : first;
}

/** `html` (markup and text) with spaces, tabs and newlines kept as WeChat keeps them. */
function keepWhitespace(html: string): string {
  let out = "";
  let inTag = false;
  for (const ch of html) {
    if (inTag) {
      out += ch;
      if (ch === ">") inTag = false;
    } else if (ch === "<") {
      out += ch;
      inTag = true;
    } else if (ch === " ") out += "&nbsp;";
    else if (ch === "\t") out += "&nbsp;&nbsp;&nbsp;&nbsp;";
    else if (ch === "\n") out += "<br>";
    else out += ch;
  }
  return out;
}

/** `code` in `lang` (none or unknown: plain) as inline-colored HTML, one `<br>` per line. */
export function highlight(code: string, lang: string, theme: "dark" | "light"): string {
  const palette = CODE_THEMES[theme];
  const name = lang.trim().toLowerCase().split(/\s+/)[0] ?? "";
  let html: string;
  try {
    html = name && hljs.getLanguage(name) ? hljs.highlight(code, { language: name, ignoreIllegals: true }).value : escapeHtml(code);
  } catch {
    html = escapeHtml(code);
  }
  html = html.replace(/<span class="([^"]*)">/g, (_, classes: string) => {
    const scope = scopeOf(classes);
    const color = palette.colors[scope] ?? palette.colors[scope.split(".")[0]];
    const italic = scope === "comment" || scope === "quote" ? "font-style:italic;" : "";
    return color ? `<span style="color:${color};${italic}">` : "<span>";
  });
  return keepWhitespace(html.replace(/\n$/, ""));
}
