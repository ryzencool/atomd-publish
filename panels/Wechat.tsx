/** @jsxImportSource nsh */
// The article panel: the open note as WeChat shows it (a web view of the
// same HTML that is copied and published), its look, and the draft box.
// The plugin (App.tsx) follows the note and renders it; this panel shows
// it, reads its images, copies it and asks the plugin to publish.
import { Clipboard, Image, Picker, Scroll, Text as NshText, View, WebView, computed, effect, mount, signal } from "nsh";
import type { WebViewRef } from "nsh";
import type { JSX } from "nsh/jsx-runtime";

import { call, connect, panel, resource, t, view } from "atomd";
import { Alert, Button, Empty, Input, Row, Section, SettingRow, Switch, Text, uiText } from "atomd/panel";
import type { Article, PublishResult, Source } from "../App";
import { attr } from "../src/render";
import { COLORS, DEFAULT_STYLE, FONTS, GAPS, LINE_HEIGHTS, SIZES, type Style, THEMES, type ThemeId, tint } from "../src/style";
import { LIMITS } from "../src/wechat";

const bg = connect<typeof import("../App").api>();
const article = resource(() => bg.article(), { reloadOn: [bg.changed] });
const style = resource(() => bg.style());

type Tab = "preview" | "style" | "publish";
const saved = (panel.params.state ?? {}) as { tab?: Tab; shell?: boolean };
const tab = signal<Tab>(saved.tab ?? "preview");
/** The preview in a phone. */
const shell = signal(saved.shell ?? true);
effect(() => view.setState({ tab: tab(), shell: shell() }));

const publishing = signal(false);
/** What publishing is doing now, as the plugin says. */
const step = signal("");
const result = signal<PublishResult | null>(null);

// ------------------------------------------------------------ images

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif" };
/** A vault image as a data: URL, read once per file version. */
const dataUrls = new Map<string, Promise<string | null>>();
function dataUrl(path: string): Promise<string | null> {
  let p = dataUrls.get(path);
  if (!p) {
    p = call("atomd.vault.read", { path, encoding: "base64" })
      .then((f) => `data:${MIME[path.split(".").pop()!.toLowerCase()] ?? "image/png"};base64,${f.data ?? ""}`)
      .catch(() => null);
    dataUrls.set(path, p);
  }
  return p;
}
const keyOf = (s: Source) => (s.kind === "file" ? s.path : s.kind === "url" ? s.url : "");

/** `a`'s HTML with each image's source: `src(i)` for image i. */
const withImages = (a: Article, src: (s: Source, i: number) => string) =>
  a.html.replace(/src="\{\{img:(\d+)\}\}"/g, (_, n: string) => src(a.images[Number(n)], Number(n)));

// ------------------------------------------------------------ preview

// The page around the article: a phone's width of white paper, or a phone
// around it (`__shell`), as WeChat shows it: the title and the author over
// the article. Its script takes the article and the images as they come, so
// typing keeps the place; places are layout offsets, true at any scale.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;padding:0;background:#ededed;-webkit-text-size-adjust:100%}
@media (prefers-color-scheme: dark){html,body{background:#1e1e1e}}
#paper{box-sizing:border-box;max-width:375px;min-height:100vh;margin:0 auto;padding:22px 16px 56px;background:#fff}
#a{position:relative}
img{max-width:100%}
img[data-k]:not([src]){display:block;width:100%;height:120px;background:#f2f2f2;border-radius:4px}
#head{margin:0 0 22px}
#head h1{margin:0 0 12px;font:600 22px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;color:#191919;letter-spacing:.5px}
#head p{margin:0;font:15px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:rgba(0,0,0,.3)}
#head p b{font-weight:400;color:#576b95;margin-right:10px}
#phone,#bar,#nav,#home{display:none}
body.shell{height:100vh;overflow:hidden}
body.shell #stage{height:100vh;display:flex;align-items:flex-start;justify-content:center;padding-top:16px;box-sizing:border-box}
body.shell #phone{display:block;position:relative;width:375px;height:812px;flex:none;border:12px solid #111;border-radius:56px;background:#fff;box-shadow:0 0 0 1.5px #3a3a3a,0 18px 50px rgba(0,0,0,.28);overflow:hidden;transform-origin:top center}
@media (prefers-color-scheme: dark){body.shell #phone{box-shadow:0 0 0 1.5px #555,0 18px 50px rgba(0,0,0,.6)}}
body.shell #island{position:absolute;top:10px;left:50%;width:118px;height:33px;margin-left:-59px;border-radius:20px;background:#000;z-index:3}
body.shell #bar{display:flex;position:absolute;top:0;left:0;right:0;height:47px;padding:0 26px 0 32px;align-items:center;justify-content:space-between;font:600 15px -apple-system,BlinkMacSystemFont,sans-serif;color:#000;background:#f7f7f7;z-index:2;box-sizing:border-box}
body.shell #nav{display:flex;color:#000;position:absolute;top:47px;left:0;right:0;height:44px;padding:0 14px;align-items:center;justify-content:space-between;background:#f7f7f7;z-index:2;box-sizing:border-box;border-bottom:.5px solid rgba(0,0,0,.08)}
body.shell #screen{position:absolute;top:91px;left:0;right:0;bottom:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch}
body.shell #screen::-webkit-scrollbar{width:0}
body.shell #paper{max-width:none;min-height:100%;padding-bottom:40px}
body.shell #home{display:block;position:absolute;bottom:8px;left:50%;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:#111;z-index:3}
</style></head><body><div id="stage"><div id="phone"><div id="island"></div>
<div id="bar"><span>9:41</span><svg width="68" height="12" viewBox="0 0 68 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y=".5" width="3" height="11.5" rx="1"/><path d="M30 3.2a8.4 8.4 0 0 1 11 0l-1.3 1.4a6.5 6.5 0 0 0-8.4 0zM32.3 5.8a5 5 0 0 1 6.4 0l-1.3 1.4a3.2 3.2 0 0 0-3.8 0zM34.6 8.4a1.6 1.6 0 0 1 1.8 0L35.5 10z"/><rect x="45.5" y=".5" width="20" height="11" rx="3.2" fill="none" stroke="currentColor" opacity=".4"/><rect x="47.5" y="2.5" width="16" height="7" rx="1.6"/><path d="M67 4v4a2 2 0 0 0 0-4z" opacity=".4"/></svg></div>
<div id="nav"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l12 12M16 4L4 16"/></svg><svg width="22" height="6" viewBox="0 0 22 6"><circle cx="3" cy="3" r="2.2"/><circle cx="11" cy="3" r="2.2"/><circle cx="19" cy="3" r="2.2"/></svg></div>
<div id="home"></div><div id="screen">
<div id="paper"><div id="head"></div><div id="a"></div></div></div></div></div>
<div id="flat"></div>
<script>
var imgs={},shell=false,paper=document.getElementById('paper');document.getElementById('flat').appendChild(paper);
function fill(){var l=document.querySelectorAll('img[data-k]');for(var i=0;i<l.length;i++){var u=imgs[l[i].getAttribute('data-k')];if(u&&l[i].getAttribute('src')!==u)l[i].setAttribute('src',u);}}
window.__set=function(h,head){document.getElementById('head').innerHTML=head;document.getElementById('a').innerHTML=h;fill();};
window.__img=function(k,u){imgs[k]=u;fill();};
function fit(){var p=document.getElementById('phone');if(!shell){p.style.transform='';return;}var s=Math.min(1,(window.innerWidth-24)/399,(window.innerHeight-24)/836);p.style.transform='scale('+s+')';}
window.__shell=function(on){var keep=last;shell=!!on;document.body.classList.toggle('shell',shell);(shell?document.getElementById('screen'):document.getElementById('flat')).appendChild(paper);fit();if(keep>-2)window.__scroll(keep);};
window.addEventListener('resize',fit);
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(a)e.preventDefault();},true);
var driving=0,pending=false,last=-2;
function S(){return shell?document.getElementById('screen'):document.scrollingElement;}
function blocks(){return document.querySelectorAll('#a div[data-b]');}
function aTop(){var y=0,e=document.getElementById('a'),stop=shell?document.getElementById('screen'):null;while(e&&e!==stop){y+=e.offsetTop;e=e.offsetParent;}return y;}
function span(l,i,b){var t=b+l[i].offsetTop;return [t,i+1<l.length?b+l[i+1].offsetTop:t+l[i].offsetHeight];}
window.__scroll=function(v){var l=blocks(),n=l.length,s=S(),y;
if(v<0||!n)y=0;else if(v>=n)y=s.scrollHeight;else{var i=Math.floor(v),r=span(l,i,aTop());y=r[0]+(v-i)*(r[1]-r[0])-12;}
driving=Date.now();last=v;s.scrollTop=Math.max(0,y);};
function report(){pending=false;var l=blocks(),n=l.length,s=S();if(!n)return;var b=aTop(),y=s.scrollTop+12,v;
if(s.scrollTop<=0)v=-1;else if(s.clientHeight+s.scrollTop>=s.scrollHeight-2)v=n;
else{var lo=0,hi=n-1;while(lo<hi){var m=(lo+hi+1)>>1;if(b+l[m].offsetTop<=y)lo=m;else hi=m-1;}var r=span(l,lo,b);v=lo+(r[1]>r[0]?Math.min(1,Math.max(0,(y-r[0])/(r[1]-r[0]))):0);}
if(Math.abs(v-last)<0.01)return;last=v;if(window.nsh)window.nsh.postMessage(JSON.stringify({scroll:v}));}
function scrolled(){if(Date.now()-driving<250)return;if(!pending){pending=true;setTimeout(report,40);}}
window.addEventListener('scroll',scrolled,{passive:true});
document.getElementById('screen').addEventListener('scroll',scrolled,{passive:true});
</script></body></html>`;

/** `a`'s HTML with each block in a box of its own: the places the preview
 * scrolls to as the editor scrolls, and reports as it is scrolled. */
function sectioned(a: Article): string {
  const c = a.cuts;
  if (c.length < 2) return a.html;
  let out = a.html.slice(0, c[0]);
  for (let i = 0; i + 1 < c.length; i++) out += `<div data-b="${i}">${a.html.slice(c[i], c[i + 1])}</div>`;
  return out + a.html.slice(c[c.length - 1]);
}

/** The preview showing now, once its page has loaded: what the editor's
 * scroll is sent to. A new one (the panel drawn again) loads anew. */
let shown: WebViewRef | null = null;

panel.onPluginMessage<{ progress?: string; scroll?: number }>((m) => {
  if (typeof m?.progress === "string") step.set(m.progress);
  if (typeof m?.scroll === "number" && shown && tab() !== "publish") shown.injectJavaScript(`window.__scroll(${m.scroll});true;`);
});

/** The title and the byline over the article, as WeChat shows them. */
function headOf(a: Article): string {
  const by = a.author ? `<b>${attr(a.author)}</b>` : "";
  const day = new Date();
  return `<h1>${attr(a.title)}</h1><p>${by}${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日</p>`;
}

function Preview() {
  let web: WebViewRef | null = null;
  // This web view's own: a page not loaded yet takes nothing.
  const ready = signal(false);
  const sent = new Set<string>();

  effect(() => {
    const a = article();
    if (!ready() || !web || !a) return;
    const html = withImages({ ...a, html: sectioned(a) }, (s, i) =>
      s.kind === "url" ? `src="${attr(s.url)}"` : s.kind === "file" ? `data-k="${attr(s.path)}"` : `data-k="missing-${i}"`,
    );
    web.injectJavaScript(`window.__set(${JSON.stringify(html)},${JSON.stringify(headOf(a))});true;`);
    for (const s of a.images) {
      if (s.kind !== "file" || sent.has(s.path)) continue;
      sent.add(s.path);
      void dataUrl(s.path).then((u) => u && web?.injectJavaScript(`window.__img(${JSON.stringify(s.path)},${JSON.stringify(u)});true;`));
    }
  });
  effect(() => {
    // In Style the preview is half as high: the article alone, readable.
    if (ready() && web) web.injectJavaScript(`window.__shell(${shell() && tab() === "preview"});true;`);
  });

  return (
    <WebView
      class="flex-1"
      html={PAGE}
      ref={(r: WebViewRef) => {
        web = r;
        ready.set(false);
      }}
      onLoad={() => {
        ready.set(true);
        shown = web;
      }}
      onMessage={(e) => {
        try {
          const m = JSON.parse(e.data) as { scroll?: unknown };
          if (typeof m.scroll === "number") void bg.previewScrolled(m.scroll);
        } catch {
          // Not ours.
        }
      }}
      testID="wechat-preview"
    />
  );
}

// ------------------------------------------------------------ copy

const copying = signal(false);
/** Just copied: the button says so for a moment. */
const copied = signal(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

async function copy() {
  const a = article();
  if (!a || copying()) return;
  copying.set(true);
  try {
    const urls = await Promise.all(a.images.map((s) => (s.kind === "file" ? dataUrl(s.path) : Promise.resolve(s.kind === "url" ? s.url : null))));
    const html = withImages(a, (_, i) => `src="${attr(urls[i] ?? "")}"`);
    const text = a.html.replace(/<br>/g, "\n").replace(/<\/(p|h\d|section|figure)>/g, "\n").replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
      .replace(/\n{3,}/g, "\n\n").trim();
    const done = await Clipboard.write({ text, html });
    if (done === "failed") {
      void call("atomd.toast.show", { message: t("copy.failed") });
    } else {
      copied.set(true);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => copied.set(false), 1600);
    }
  } finally {
    copying.set(false);
  }
}

// ------------------------------------------------------------ small parts

/** One of a few choices, pressed to pick. */
function Choice(props: { label: string; on: () => boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      class="h-7 px-2.5 items-center justify-center rounded-(--radius-ui) border"
      classList={{ "bg-foreground border-foreground": props.on(), "border-border hover:bg-accent": !props.on() }}
      onPress={props.onPress}
      role="radio"
      accessibilityState={{ checked: props.on() }}
      testID={props.testID}
    >
      <NshText class={props.on() ? "text-background" : "text-foreground"} style={{ fontSize: uiText(12) }}>{props.label}</NshText>
    </View>
  );
}

function Choices<T extends string | number>(props: { options: readonly T[]; value: () => T | undefined; label: (v: T) => string; pick: (v: T) => void; id: string }) {
  return (
    <Row gap={6} className="flex-wrap">
      {props.options.map((o) => (
        <Choice label={props.label(o)} on={() => props.value() === o} onPress={() => props.pick(o)} testID={`${props.id}-${o}`} />
      ))}
    </Row>
  );
}

const themes = resource(() => bg.themes(), { reloadOn: [bg.changed] });

/** Makes a template (from the clipboard's CSS, or a starter) and picks it. */
async function newTheme(fromClipboard: boolean) {
  let css: string | undefined;
  if (fromClipboard) {
    css = (await Clipboard.readText().catch(() => "")).trim();
    if (!css) {
      void call("atomd.toast.show", { message: t("theme.import.empty") });
      return;
    }
  }
  await bg.newTheme(css);
  style.reload();
  themes.reload();
  if (css) void call("atomd.toast.show", { message: t("theme.import.done") });
}

/** Asks how to add a theme: a blank one to write, or CSS copied from
 * mdnice, doocs/md or any other editor. */
async function addTheme() {
  const id = await call("atomd.dialog.pick", {
    title: t("theme.add"),
    items: [
      { id: "blank", label: t("theme.new"), detail: t("theme.new.detail"), icon: "file-text" },
      { id: "clipboard", label: t("theme.import"), detail: t("theme.import.detail"), icon: "paste" },
    ],
  }).catch(() => null);
  if (id) await newTheme(id === "clipboard");
}

/** The note's own theme, when it has one (its `wechat_theme`); undefined
 * when it uses the vault's. */
const own = () => article()?.ownTheme ?? undefined;
const isBuiltin = (name: string): name is ThemeId => THEMES.includes(name as ThemeId);
/** The built-in theme the preview draws with, if any. */
function shownTheme(): ThemeId | undefined {
  const o = own();
  if (o !== undefined) return isBuiltin(o) ? o : undefined;
  return style()?.template ? undefined : style()?.theme;
}
/** The template the preview draws with, if any. */
const editing = () => (own() !== undefined ? (isBuiltin(own()!) ? null : own()!) : style()?.template ?? null);

/** Picks a theme: the note's own while it has one, else the vault's. */
function pickLook(name: string, next: Partial<Style>) {
  if (own() !== undefined) void bg.setNoteTheme(name);
  else set(next);
}

const set = (next: Partial<Style>) => style.change(() => ({ ...style()!, ...next }), () => bg.setStyle(next));

// ------------------------------------------------------------ style

type Children = JSX.Element | JSX.Element[] | string | number | null | undefined | false;

// What the theme cards draw: a page of the article, white as WeChat's.
const PAPER = "#ffffff"; // atomd-allow-color
const INK = "#3f3f3f"; // atomd-allow-color
const LINE = "#e6e6e6"; // atomd-allow-color
const RULE = "#eaecef"; // atomd-allow-color
const MONO = "Menlo, Monaco, Consolas, monospace"; // atomd-allow-font

const accent = () => style()?.color ?? DEFAULT_STYLE.color;

/** A heading as theme `id` draws it, small. */
function MockHeading(props: { id: ThemeId }) {
  const a = accent();
  const word = t("theme.sample");
  const text = (color: string, more: Record<string, unknown> = {}) => (
    <NshText style={{ fontSize: 9, fontWeight: "700", color, ...more }}>{word}</NshText>
  );
  switch (props.id) {
    case "classic":
      return <View class="self-center px-1 pb-0.5" style={{ borderBottomWidth: 1.5, borderColor: a }}>{text(INK)}</View>;
    case "simple":
      return <View class="self-start">{text(INK)}</View>;
    case "elegant":
      return <View class="self-stretch items-center pb-0.5" style={{ borderBottomWidth: 1, borderColor: tint(a, 0.35) }}>{text(a, { letterSpacing: 1.5, fontWeight: "600" })}</View>;
    case "card":
      return <View class="self-stretch px-1.5 py-0.5 rounded" style={{ backgroundColor: a }}>{text(PAPER)}</View>;
    case "ink":
      return (
        <Row gap={3} className="self-center items-center">
          <NshText style={{ fontSize: 6, color: tint(a, 0.7) }}>◆</NshText>
          {text(INK, { letterSpacing: 1.5, fontWeight: "600" })}
          <NshText style={{ fontSize: 6, color: tint(a, 0.7) }}>◆</NshText>
        </Row>
      );
    case "geek":
      return (
        <View class="flex-row self-stretch items-center pb-0.5" style={{ borderBottomWidth: 1, borderColor: RULE }}>
          <NshText style={{ fontSize: 9, color: a, fontFamily: MONO, marginRight: 3 }}>##</NshText>{/* atomd-allow-font */}
          {text(INK)}
        </View>
      );
    case "fresh":
      return <View class="self-center px-2 rounded-full" style={{ borderWidth: 1, borderColor: tint(a, 0.55) }}>{text(a)}</View>;
  }
}

/** A few lines of text under a heading. */
function MockLines() {
  return (
    <View class="gap-1 self-stretch">
      {(["100%", "86%", "94%"] as const).map((w) => (
        <View class="h-1 rounded-full" style={{ width: w, backgroundColor: LINE }} />
      ))}
    </View>
  );
}

/** One theme to pick: a small page drawn in it, and its name. */
function ThemeCard(props: { label: string; on: () => boolean; onPress: () => void; testID: string; children?: Children }) {
  return (
    <View class="w-[84px] gap-1.5 items-center" onPress={props.onPress} role="radio" accessibilityLabel={props.label} accessibilityState={{ checked: props.on() }} testID={props.testID}>
      <View class="w-full p-0.5 rounded-xl border-2" classList={{ "border-foreground": props.on(), "border-transparent": !props.on() }}>
        <View class="w-full h-[60px] rounded-lg border border-border p-2 gap-1.5 overflow-hidden" style={{ backgroundColor: PAPER }}>
          {props.children}
        </View>
      </View>
      <NshText class={props.on() ? "text-foreground font-medium" : "text-muted-foreground"} style={{ fontSize: uiText(12), numberOfLines: 1 }}>
        {props.label}
      </NshText>
    </View>
  );
}

/** A theme of the themes folder: its colors, as no page of it is drawn here. */
function TemplateMock(props: { colors: string[] }) {
  const main = props.colors[0] ?? INK;
  return (
    <>
      <View class="flex-row self-stretch items-center justify-between">
        <NshText style={{ fontSize: 9, fontWeight: "700", color: main }}>{t("theme.sample")}</NshText>
        <Row gap={2}>
          {(props.colors.length ? props.colors : [LINE]).map((c) => (
            <View class="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: c }} />
          ))}
        </Row>
      </View>
      <MockLines />
    </>
  );
}

/** Every theme as a card: the built-in ones, the themes folder's, and one to add. */
function Gallery() {
  const files = () => themes()?.files ?? [];
  return (
    <View class="gap-2">
      <Row gap={12} className="flex-wrap">
        {THEMES.map((id) => (
          <ThemeCard label={t(`theme.${id}`)} on={() => shownTheme() === id} onPress={() => pickLook(id, { theme: id, template: null })} testID={`theme-${id}`}>
            <MockHeading id={id} />
            <MockLines />
          </ThemeCard>
        ))}
        {files().map((f) => (
          <ThemeCard label={f.name.replace(/\.(css|md|markdown)$/i, "")} on={() => editing() === f.name} onPress={() => pickLook(f.name, { template: f.name })} testID={`template-${f.name}`}>
            <TemplateMock colors={f.colors} />
          </ThemeCard>
        ))}
        <View class="w-[84px] gap-1.5 items-center" onPress={() => void addTheme()} role="button" accessibilityLabel={t("theme.add")} testID="theme-add">
          <View class="w-full h-[68px] rounded-xl border border-dashed border-border items-center justify-center hover:bg-accent">
            <NshText class="text-muted-foreground" style={{ fontSize: uiText(20) }}>+</NshText>
          </View>
          <NshText class="text-muted-foreground" style={{ fontSize: uiText(12) }}>{t("theme.add")}</NshText>
        </View>
      </Row>
      {editing() ? (
        <Row gap={6} className="items-center">
          <View class="flex-1">
            <Text size="xs" tone="faint">{t("theme.from", { path: `${themes()?.folder ?? ""}/${editing()}` })}</Text>
          </View>
          <NshText class="text-xs text-foreground underline" onPress={() => void bg.editTheme(editing()!)} testID="theme-edit">{t("theme.edit")}</NshText>
        </Row>
      ) : files().length ? null : (
        <Text size="xs" tone="faint">{t("theme.hint", { folder: themes()?.folder ?? "" })}</Text>
      )}
    </View>
  );
}

/** Says the note has its own theme, and gives it back the vault's. */
function OwnTheme() {
  return (
    <>
      {own() !== undefined ? (
        <Row gap={8} className="items-center px-3 py-2 rounded-lg bg-muted">
          <View class="flex-1">
            <Text size="xs" tone="muted">{t("theme.own")}</Text>
          </View>
          <NshText class="text-xs text-foreground underline" onPress={() => void bg.setNoteTheme(null)} testID="theme-own-clear">{t("theme.own.clear")}</NshText>
        </Row>
      ) : null}
    </>
  );
}

/** A few options side by side, one picked, as a segmented control. */
function Segmented<T extends string | number>(props: { options: readonly T[]; value: () => T | undefined; label: (v: T) => string; pick: (v: T) => void; id: string }) {
  return (
    <Row gap={2} className="p-0.5 rounded-(--radius-ui) bg-muted">
      {props.options.map((o) => (
        <View
          class="h-6 px-2.5 items-center justify-center rounded-(--radius-sm)"
          classList={{ "bg-background shadow-sm": props.value() === o, "hover:bg-hover": props.value() !== o }}
          onPress={() => props.pick(o)}
          role="radio"
          accessibilityState={{ checked: props.value() === o }}
          testID={`${props.id}-${o}`}
        >
          <NshText class={props.value() === o ? "text-foreground" : "text-muted-foreground"} style={{ fontSize: uiText(12) }}>{props.label(o)}</NshText>
        </View>
      ))}
    </Row>
  );
}

/** A value stepped through `steps` with − and +. */
function Stepper<T extends number>(props: { steps: readonly T[]; value: () => T | undefined; show: (v: T) => string; pick: (v: T) => void; id: string; label: string }) {
  const at = () => {
    const v = props.value();
    const i = props.steps.indexOf(v as T);
    return i >= 0 ? i : props.steps.findIndex((s) => s >= (v ?? 0));
  };
  const go = (d: number) => {
    const i = Math.min(props.steps.length - 1, Math.max(0, at() + d));
    props.pick(props.steps[i]);
  };
  const button = (d: number, sign: string) => (
    <View
      class="w-7 h-6 items-center justify-center rounded-(--radius-sm)"
      classList={{ "hover:bg-hover": (d < 0 ? at() > 0 : at() < props.steps.length - 1), "opacity-40": (d < 0 ? at() <= 0 : at() >= props.steps.length - 1) }}
      onPress={() => go(d)}
      role="button"
      accessibilityLabel={`${props.label} ${sign}`}
      testID={`${props.id}-${d < 0 ? "down" : "up"}`}
    >
      <NshText class="text-foreground" style={{ fontSize: uiText(14) }}>{sign}</NshText>
    </View>
  );
  return (
    <Row gap={2} className="p-0.5 items-center rounded-(--radius-ui) bg-muted">
      {button(-1, "−")}
      <View class="min-w-11 items-center">
        <NshText class="text-foreground" style={{ fontSize: uiText(12), fontVariant: ["tabular-nums"] }}>{props.value() === undefined ? "" : props.show(props.value()!)}</NshText>
      </View>
      {button(1, "+")}
    </Row>
  );
}

/** Settings rows in one rounded box, hairlines between them. */
function Group(props: { title: string; children?: Children }) {
  return (
    <Section title={props.title}>
      <View class="rounded-lg border border-border px-3">{props.children}</View>
    </Section>
  );
}

/** One row of a group: its label on the left, its control on the right. */
function Line(props: { label: string; help?: string; last?: boolean; children?: Children }) {
  return (
    <View class="flex-row items-center gap-3 py-2" classList={{ "border-b border-border": !props.last }}>
      <View class="flex-1 gap-0.5">
        <NshText class="text-foreground" style={{ fontSize: uiText(13) }}>{props.label}</NshText>
        {props.help ? <NshText class="text-muted-foreground" style={{ fontSize: uiText(11) }}>{props.help}</NshText> : null}
      </View>
      {props.children}
    </View>
  );
}

/** Every knob back to the default; the theme stays. */
const resetKnobs = () => {
  const { theme: _t, template: _p, ...knobs } = DEFAULT_STYLE;
  set(knobs);
};

function StyleTab() {
  const s = () => style();
  return (
    <Scroll class="flex-1">
      <View class="gap-5 p-4">
        <OwnTheme />
        <Section title={t("style.theme")}>
          <Gallery />
        </Section>
        <Section title={t("style.color")}>
          <Row gap={8} className="flex-wrap">
            {COLORS.map((c) => (
              <View
                class="w-7 h-7 rounded-full items-center justify-center border-2"
                classList={{ "border-foreground": s()?.color.toLowerCase() === c.hex.toLowerCase(), "border-transparent": s()?.color.toLowerCase() !== c.hex.toLowerCase() }}
                onPress={() => set({ color: c.hex })}
                role="radio"
                accessibilityLabel={t(`color.${c.id}`)}
                accessibilityState={{ checked: s()?.color.toLowerCase() === c.hex.toLowerCase() }}
                testID={`color-${c.id}`}
              >
                <View class="w-5 h-5 rounded-full" style={{ backgroundColor: c.hex }} />
              </View>
            ))}
          </Row>
        </Section>
        <Group title={t("style.group.text")}>
          <Line label={t("style.font")}>
            <Segmented id="font" options={FONTS} value={() => s()?.font} label={(v) => t(`font.${v}`)} pick={(font) => set({ font })} />
          </Line>
          <Line label={t("style.size")}>
            <Stepper id="size" label={t("style.size")} steps={SIZES} value={() => s()?.size} show={(v) => `${v}px`} pick={(size) => set({ size })} />
          </Line>
          <Line label={t("style.lineHeight")}>
            <Stepper id="line" label={t("style.lineHeight")} steps={LINE_HEIGHTS} value={() => s()?.lineHeight} show={(v) => `${v}`} pick={(lineHeight) => set({ lineHeight })} />
          </Line>
          <Line label={t("style.gap")} last>
            <Stepper id="gap" label={t("style.gap")} steps={GAPS} value={() => s()?.gap} show={(v) => `${v}×`} pick={(gap) => set({ gap })} />
          </Line>
        </Group>
        <Group title={t("style.group.details")}>
          <Line label={t("style.indent")}><Switch checked={s()?.indent ?? false} onChange={(indent) => set({ indent })} label={t("style.indent")} /></Line>
          <Line label={t("style.justify")}><Switch checked={s()?.justify ?? false} onChange={(justify) => set({ justify })} label={t("style.justify")} /></Line>
          <Line label={t("style.captions")}><Switch checked={s()?.captions ?? true} onChange={(captions) => set({ captions })} label={t("style.captions")} /></Line>
          <Line label={t("style.linkNotes")} help={t("style.linkNotes.help")} last>
            <Switch checked={s()?.linkNotes ?? true} onChange={(linkNotes) => set({ linkNotes })} label={t("style.linkNotes")} />
          </Line>
        </Group>
        <Group title={t("style.code")}>
          <Line label={t("style.code.colors")}>
            <Segmented id="code" options={["dark", "light"] as const} value={() => s()?.codeTheme} label={(v) => t(`code.${v}`)} pick={(codeTheme) => set({ codeTheme })} />
          </Line>
          <Line label={t("style.macDots")} last><Switch checked={s()?.macDots ?? true} onChange={(macDots) => set({ macDots })} label={t("style.macDots")} /></Line>
        </Group>
        <Row>
          <Button variant="ghost" label={t("style.reset")} onPress={resetKnobs} testID="style-reset" />
        </Row>
      </View>
    </Scroll>
  );
}

// ------------------------------------------------------------ publish

const account = resource(() => bg.hasAccount(), { reloadOn: [bg.changed] });

async function publish() {
  if (publishing()) return;
  const a = article();
  const outside = a?.images.filter((i) => i.kind === "url" && !/^https?:\/\/mmbiz\.q(pic|logo)\.cn\//.test(i.url)).length ?? 0;
  if (outside) {
    const ok = await call("atomd.dialog.confirm", { title: t("publish.outside.title"), message: t("publish.outside", { count: outside }), confirmLabel: t("publish.add") }).catch(() => false);
    if (!ok) return;
  }
  publishing.set(true);
  result.set(null);
  step.set(t("publish.starting"));
  try {
    result.set(await bg.publish());
  } catch (e) {
    result.set({ ok: false, error: "wechat", message: String((e as Error)?.message ?? e) });
  } finally {
    publishing.set(false);
    step.set("");
  }
}

function Outcome() {
  const r = () => result();
  return (
    <>
      {r()?.ok ? (
        <View class="gap-2">
          <Alert type="success" title={(r() as { updated: boolean }).updated ? t("publish.updated") : t("publish.added")} message={t("publish.next")} />
          <Row><Button label={t("publish.openBackend")} onPress={() => void bg.openBackend()} /></Row>
        </View>
      ) : r() ? (
        <Failure r={r() as Extract<PublishResult, { ok: false }>} />
      ) : null}
    </>
  );
}

function Failure(props: { r: Extract<PublishResult, { ok: false }> }) {
  const r = props.r;
  if (r.error === "ip") {
    return (
      <View class="gap-2">
        <Alert type="error" title={t("error.ip")} message={t("error.ip.help", { ip: r.ip ?? "?" })} />
        <Row>
          {r.ip ? <Button label={t("error.ip.copy")} onPress={() => void Clipboard.writeText(r.ip!)} /> : null}
          <Button label={t("publish.openBackend")} onPress={() => void bg.openBackend()} />
        </Row>
      </View>
    );
  }
  return <Alert type="error" title={t(`error.${r.error}`)} message={r.message ? t(`error.${r.error}.help`, { detail: r.message }) : t(`error.${r.error}.help`, { detail: "" })} />;
}

/** A field written into the note's front matter as it is typed. */
function MetaField(props: { label: string; field: "title" | "author" | "digest" | "source"; limit?: number; placeholder?: string }) {
  const value = signal<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shown = () => value() ?? (article()?.[props.field] ?? "");
  const count = () => [...shown()].length;
  return (
    <View class="gap-1">
      <Row justify="between">
        <Text size="sm" tone="muted">{props.label}</Text>
        {props.limit ? <Text size="xs" tone={count() > props.limit ? "danger" : "faint"}>{`${count()}/${props.limit}`}</Text> : null}
      </Row>
      <Input
        value={shown()}
        placeholder={props.placeholder}
        onChange={(v) => {
          value.set(v);
          clearTimeout(timer);
          timer = setTimeout(() => void bg.setMeta({ [props.field]: v }).then(() => value.set(null)), 700);
        }}
      />
    </View>
  );
}

// ------------------------------------------------------------ cover

/** Vault images shown small, as data: URLs once read. */
const thumbs = signal<Record<string, string>>({});
function thumb(path: string): string | undefined {
  const u = thumbs()[path];
  if (u === undefined) void dataUrl(path).then((d) => d && thumbs.set({ ...thumbs(), [path]: d }));
  return u;
}

/** `bytes` as base64, a chunk at a time (no argument list too long). */
function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// What the cover strip shows: the cover and the note's images, which
// change seldom while typing, so the strip is drawn again only then.
const cover = computed(() => article()?.cover ?? null);
const coverAuto = computed(() => article()?.coverAuto ?? true);
const noteImages = computed(() => [...new Set((article()?.images ?? []).flatMap((s) => (s.kind === "file" ? [s.path] : [])))].join("\n"));
const adding = signal(false);

/** Picks an image on the device (the photo library on phones), keeps it
 * with the note and makes it the cover. */
async function pickCover() {
  if (adding()) return;
  let picked: Awaited<ReturnType<typeof Picker.pickImages>>[number] | undefined;
  try {
    [picked] = await Picker.pickImages({ maxDimension: 2000, quality: 0.9 });
  } catch {
    void call("atomd.toast.show", { message: t("cover.failed") });
    return;
  }
  if (!picked) return;
  adding.set(true);
  try {
    const f = picked.file;
    const ext = f.type === "image/png" ? "png" : f.type === "image/gif" ? "gif" : "jpg";
    const name = /\.[a-z0-9]+$/i.test(f.name) ? f.name : `cover.${ext}`;
    await bg.addCover({ name, data: base64(await f.bytes()), mime: f.type });
  } catch {
    void call("atomd.toast.show", { message: t("cover.failed") });
  } finally {
    adding.set(false);
  }
}

/** One picture to pick: a vault image, ringed when it is the cover. */
function Thumb(props: { path: string }) {
  return (
    <View
      class="relative w-16 h-16 rounded-md overflow-hidden border-2 bg-muted"
      classList={{ "border-foreground": cover() === props.path, "border-transparent": cover() !== props.path }}
      onPress={() => void bg.setCover(props.path)}
      accessibilityLabel={props.path.split("/").pop()}
      testID={`cover-${props.path}`}
    >
      <Image src={thumb(props.path)} class="absolute inset-0" style={{ objectFit: "cover" }} />
    </View>
  );
}

/** The cover as the feed shows it (2.35:1), and what to pick it from: the
 * note's images, or one from the device. */
function Cover() {
  return (
    <View class="gap-2">
      <Row gap={8} className="items-center">
        <View class="flex-1">
          <Text size="sm" tone="muted">{t("meta.cover")}</Text>
        </View>
        {cover() && coverAuto() ? <Text size="xs" tone="faint">{t("cover.auto")}</Text> : null}
        {cover() && !coverAuto() ? (
          <NshText class="text-xs text-muted-foreground underline" onPress={() => void bg.setCover(null)} testID="cover-auto">
            {t("cover.useFirst")}
          </NshText>
        ) : null}
      </Row>
      <View class="relative w-full rounded-lg overflow-hidden bg-muted items-center justify-center" style={{ aspectRatio: 2.35 }}>
        {cover() ? (
          <Image src={thumb(cover()!)} class="absolute inset-0" style={{ objectFit: "cover" }} />
        ) : (
          <Text size="xs" tone="danger">{t("cover.none")}</Text>
        )}
      </View>
      <Scroll horizontal>
        <Row gap={8}>
          <View
            class="w-16 h-16 rounded-md border border-dashed border-border items-center justify-center"
            onPress={() => void pickCover()}
            accessibilityLabel={t("cover.pick")}
            testID="cover-pick"
          >
            <NshText class="text-xl text-muted-foreground">{adding() ? "…" : "+"}</NshText>
          </View>
          {noteImages() ? noteImages().split("\n").map((p) => <Thumb path={p} />) : null}
          {cover() && !noteImages().split("\n").includes(cover()!) ? <Thumb path={cover()!} /> : null}
        </Row>
      </Scroll>
      <Text size="xs" tone="faint">{t("cover.help")}</Text>
    </View>
  );
}

function PublishTab() {
  return (
    <Scroll class="flex-1">
      <View class="gap-4 p-4">
        {account() === false ? <Alert type="warning" title={t("account.missing")} message={t("account.missing.help")} /> : null}
        <Cover />
        <MetaField label={t("meta.title")} field="title" limit={LIMITS.title} />
        <MetaField label={t("meta.author")} field="author" limit={LIMITS.author} placeholder={t("meta.author.placeholder")} />
        <MetaField label={t("meta.digest")} field="digest" limit={LIMITS.digest} placeholder={t("meta.digest.placeholder")} />
        <MetaField label={t("meta.source")} field="source" placeholder={t("meta.source.placeholder")} />
        <Row>
          <Button
            variant="primary"
            label={publishing() ? t("publish.busy") : article()?.draft ? t("publish.update") : t("publish.add")}
            disabled={publishing() || !article() || account() === false}
            onPress={() => void publish()}
            testID="publish"
          />
        </Row>
        {step() ? <Text size="sm" tone="muted">{step()}</Text> : null}
        <Outcome />
        <Text size="xs" tone="faint">{t("publish.note")}</Text>
      </View>
    </Scroll>
  );
}

// ------------------------------------------------------------ the page

function Status() {
  const a = () => article();
  const missing = () => a()?.images.filter((i) => i.kind === "missing").length ?? 0;
  const notes = () => (a()?.warnings ?? []).map((w) => t(`warning.${w}`));
  return (
    <Row justify="between" gap={8} className="px-3 py-1.5 border-t border-border">
      <Row gap={8} className="flex-1 flex-wrap">
        <Text size="xs" tone="faint">{t("status.words", { count: a()?.words ?? 0 })}</Text>
        {missing() ? <Text size="xs" tone="danger">{t("status.missing", { count: missing() })}</Text> : null}
        {notes().map((n) => <Text size="xs" tone="faint">{n}</Text>)}
      </Row>
      <View
        class="h-6 px-2 items-center justify-center rounded-(--radius-sm) hover:bg-hover"
        onPress={() => shell.set(!shell())}
        role="switch"
        accessibilityState={{ checked: shell() }}
        testID="shell"
      >
        <NshText class={shell() ? "text-foreground" : "text-muted-foreground"} style={{ fontSize: uiText(11) }}>{t(shell() ? "shell.on" : "shell.off")}</NshText>
      </View>
    </Row>
  );
}

/** The three parts, one pressed: a segmented control. */
function Tabs() {
  return (
    <Row gap={2} className="p-0.5 rounded-(--radius-ui) bg-muted">
      {(["preview", "style", "publish"] as const).map((k) => (
        <View
          class="h-6 px-2.5 items-center justify-center rounded-(--radius-sm)"
          classList={{ "bg-background shadow-sm": tab() === k, "hover:bg-hover": tab() !== k }}
          onPress={() => tab.set(k)}
          role="tab"
          accessibilityState={{ selected: tab() === k }}
          testID={`tab-${k}`}
        >
          <NshText class={tab() === k ? "text-foreground" : "text-muted-foreground"} style={{ fontSize: uiText(12) }}>{t(`tab.${k}`)}</NshText>
        </View>
      ))}
    </Row>
  );
}

/** What the panel's body shows. Only a change of it draws the body anew:
 * a new render of the article goes into the preview that is there, which
 * keeps its place (drawing it anew would load a new web view each time). */
const body = computed(() => (article.error() ? "failed" : article() === null ? "empty" : "article"));

function Wechat() {
  return (
    <View class="flex-1 bg-background">
      <Row justify="between" className="px-3 py-2 border-b border-border">
        <Tabs />
        <Button
          variant="primary"
          label={copied() ? t("copy.done.short") : copying() ? t("copy.busy") : t("copy.label")}
          disabled={!article() || copying()}
          onPress={() => void copy()}
          testID="copy"
        />
      </Row>
      {body() === "failed" ? (
        <Empty title={t("failed")} text={String(article.error())} />
      ) : body() === "empty" ? (
        <Empty title={t("empty.title")} text={t("empty.text")} />
      ) : (
        <View class="flex-1">
          {/* The preview stays while the look changes under it: every
              change shows at once. */}
          <View classList={{ "flex-1": tab() === "preview", "h-[44%]": tab() === "style", hidden: tab() === "publish" }}>
            <Preview />
          </View>
          {tab() === "style" ? <View class="flex-1 border-t border-border"><StyleTab /></View> : null}
          {tab() === "publish" ? <PublishTab /> : null}
          {tab() === "preview" ? <Status /> : null}
        </View>
      )}
    </View>
  );
}

mount(Wechat);
