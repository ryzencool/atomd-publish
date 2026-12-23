/** @jsxImportSource nsh */
// WeChat's side of the panel: the article as WeChat shows it (a web view of
// the same HTML that is copied and published), its look, and the draft box.
import { Clipboard, Scroll, Text as NshText, View, WebView, effect, signal } from "nsh";
import type { WebViewRef } from "nsh";

import { call, resource, t } from "atomd";
import { Alert, Button, Row, Section, Switch, Text, uiText } from "atomd/panel";
import type { Article, PublishResult, Source } from "../App";
import { attr } from "../src/wechat/render";
import { COLORS, DEFAULT_STYLE, FONTS, GAPS, LINE_HEIGHTS, SIZES, type Style, THEMES, type ThemeId, tint } from "../src/wechat/style";
import { LIMITS } from "../src/wechat/api";
import { type Children, Cover, Group, Line, MetaField, Segmented, Stepper, dataUrl } from "./parts";
import { bg, doc, preview, shell, step, tab } from "./state";

/** The shown note, when WeChat draws it. */
const article = (): Article | null => {
  const d = doc();
  return d?.platform === "wechat" ? d : null;
};
const style = resource(() => bg.wechatStyle());

const publishing = signal(false);
const result = signal<PublishResult | null>(null);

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

preview.scroll = (at) => {
  if (shown && tab() !== "publish") shown.injectJavaScript(`window.__scroll(${at});true;`);
};

/** The title and the byline over the article, as WeChat shows them. */
function headOf(a: Article): string {
  const by = a.author ? `<b>${attr(a.author)}</b>` : "";
  const day = new Date();
  return `<h1>${attr(a.title)}</h1><p>${by}${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日</p>`;
}

export function Preview() {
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

// ------------------------------------------------------------ style

const themes = resource(() => bg.wechatThemes(), { reloadOn: [bg.changed] });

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
  await bg.newWechatTheme(css);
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
  if (own() !== undefined) void bg.setWechatNoteTheme(name);
  else set(next);
}

const set = (next: Partial<Style>) => style.change(() => ({ ...style()!, ...next }), () => bg.setWechatStyle(next));

// ------------------------------------------------------------ style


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
          <NshText class="text-xs text-foreground underline" onPress={() => void bg.editWechatTheme(editing()!)} testID="theme-edit">{t("theme.edit")}</NshText>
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
          <NshText class="text-xs text-foreground underline" onPress={() => void bg.setWechatNoteTheme(null)} testID="theme-own-clear">{t("theme.own.clear")}</NshText>
        </Row>
      ) : null}
    </>
  );
}

/** Every knob back to the default; the theme stays. */
const resetKnobs = () => {
  const { theme: _t, template: _p, ...knobs } = DEFAULT_STYLE;
  set(knobs);
};

export function StyleTab() {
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

const account = resource(() => bg.hasWechatAccount(), { reloadOn: [bg.changed] });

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
    result.set(await bg.publishWechat());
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
          <Row><Button label={t("publish.openBackend")} onPress={() => void bg.openWechatBackend()} /></Row>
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
          <Button label={t("publish.openBackend")} onPress={() => void bg.openWechatBackend()} />
        </Row>
      </View>
    );
  }
  return <Alert type="error" title={t(`error.${r.error}`)} message={r.message ? t(`error.${r.error}.help`, { detail: r.message }) : t(`error.${r.error}.help`, { detail: "" })} />;
}
export function PublishTab() {
  return (
    <Scroll class="flex-1">
      <View class="gap-4 p-4">
        {account() === false ? <Alert type="warning" title={t("account.missing")} message={t("account.missing.help")} /> : null}
        <Cover aspect={2.35} help={t("cover.help")} />
        <MetaField label={t("meta.title")} field="title" read={() => article()?.title ?? ""} limit={LIMITS.title} />
        <MetaField label={t("meta.author")} field="author" read={() => article()?.author ?? ""} limit={LIMITS.author} placeholder={t("meta.author.placeholder")} />
        <MetaField label={t("meta.digest")} field="digest" read={() => article()?.digest ?? ""} limit={LIMITS.digest} placeholder={t("meta.digest.placeholder")} />
        <MetaField label={t("meta.source")} field="source" read={() => article()?.source ?? ""} placeholder={t("meta.source.placeholder")} />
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

export function Status() {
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

/** Copies the article for WeChat's editor: HTML with its images inline. */
export function Action() {
  return (
    <Button
      variant="primary"
      label={copied() ? t("copy.done.short") : copying() ? t("copy.busy") : t("copy.label")}
      disabled={!article() || copying()}
      onPress={() => void copy()}
      testID="copy"
    />
  );
}
