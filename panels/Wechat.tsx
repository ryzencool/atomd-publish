/** @jsxImportSource nsh */
// The article panel: the open note as WeChat shows it (a web view of the
// same HTML that is copied and published), its look, and the draft box.
// The plugin (App.tsx) follows the note and renders it; this panel shows
// it, reads its images, copies it and asks the plugin to publish.
import { Clipboard, Scroll, Text as NshText, View, WebView, effect, mount, signal } from "nsh";
import type { WebViewRef } from "nsh";

import { call, connect, panel, resource, t, view } from "atomd";
import { Alert, Button, Empty, Input, Row, Section, SettingRow, Switch, Text, uiText } from "atomd/panel";
import type { Article, PublishResult, Source } from "../App";
import { attr } from "../src/render";
import { COLORS, FONTS, GAPS, LINE_HEIGHTS, SIZES, type Style, THEMES } from "../src/style";
import { LIMITS } from "../src/wechat";

const bg = connect<typeof import("../App").api>();
const article = resource(() => bg.article(), { reloadOn: [bg.changed] });
const style = resource(() => bg.style());

type Tab = "preview" | "style" | "publish";
const saved = (panel.params.state ?? {}) as { tab?: Tab };
const tab = signal<Tab>(saved.tab ?? "preview");
effect(() => view.setState({ tab: tab() }));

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

// The page around the article: a phone's width of white paper. Its script
// takes the article and the images as they come, so typing keeps the place.
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;padding:0;background:#ededed;-webkit-text-size-adjust:100%}
@media (prefers-color-scheme: dark){html,body{background:#1e1e1e}}
#paper{box-sizing:border-box;max-width:375px;min-height:100vh;margin:0 auto;padding:22px 16px 56px;background:#fff}
img{max-width:100%}
img[data-k]:not([src]){display:block;width:100%;height:120px;background:#f2f2f2;border-radius:4px}
</style></head><body><div id="paper"><div id="a"></div></div>
<script>
var imgs={};
function fill(){var l=document.querySelectorAll('img[data-k]');for(var i=0;i<l.length;i++){var u=imgs[l[i].getAttribute('data-k')];if(u&&l[i].getAttribute('src')!==u)l[i].setAttribute('src',u);}}
window.__set=function(h){document.getElementById('a').innerHTML=h;fill();};
window.__img=function(k,u){imgs[k]=u;fill();};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(a)e.preventDefault();},true);
</script></body></html>`;

function Preview() {
  let web: WebViewRef | null = null;
  const loaded = signal(false);
  const sent = new Set<string>();

  effect(() => {
    const a = article();
    if (!loaded() || !web || !a) return;
    const html = withImages(a, (s, i) =>
      s.kind === "url" ? `src="${attr(s.url)}"` : s.kind === "file" ? `data-k="${attr(s.path)}"` : `data-k="missing-${i}"`,
    );
    web.injectJavaScript(`window.__set(${JSON.stringify(html)});true;`);
    for (const s of a.images) {
      if (s.kind !== "file" || sent.has(s.path)) continue;
      sent.add(s.path);
      void dataUrl(s.path).then((u) => u && web?.injectJavaScript(`window.__img(${JSON.stringify(s.path)},${JSON.stringify(u)});true;`));
    }
  });

  return (
    <WebView
      class="flex-1"
      html={PAGE}
      ref={(r: WebViewRef) => (web = r)}
      onLoad={() => loaded.set(true)}
      testID="wechat-preview"
    />
  );
}

// ------------------------------------------------------------ copy

const copying = signal(false);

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
    void call("atomd.toast.show", { message: done === "failed" ? t("copy.failed") : t("copy.done") });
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

const set = (next: Partial<Style>) => style.change(() => ({ ...style()!, ...next }), () => bg.setStyle(next));

function StyleTab() {
  const s = () => style();
  return (
    <Scroll class="flex-1">
      <View class="gap-5 p-4">
        <Section title={t("style.theme")}>
          <Choices id="theme" options={THEMES} value={() => s()?.theme} label={(v) => t(`theme.${v}`)} pick={(theme) => set({ theme })} />
        </Section>
        <Section title={t("style.color")}>
          <Row gap={10} className="flex-wrap">
            {COLORS.map((c) => (
              <View
                class="w-6 h-6 rounded-full items-center justify-center border-2"
                classList={{ "border-foreground": s()?.color.toLowerCase() === c.hex.toLowerCase(), "border-transparent": s()?.color.toLowerCase() !== c.hex.toLowerCase() }}
                onPress={() => set({ color: c.hex })}
                accessibilityLabel={t(`color.${c.id}`)}
                tooltip={t(`color.${c.id}`)}
                testID={`color-${c.id}`}
              >
                <View class="w-4.5 h-4.5 rounded-full" style={{ backgroundColor: c.hex }} />
              </View>
            ))}
          </Row>
        </Section>
        <Section title={t("style.font")}>
          <Choices id="font" options={FONTS} value={() => s()?.font} label={(v) => t(`font.${v}`)} pick={(font) => set({ font })} />
        </Section>
        <Section title={t("style.size")}>
          <Choices id="size" options={SIZES} value={() => s()?.size} label={(v) => `${v}`} pick={(size) => set({ size })} />
        </Section>
        <Section title={t("style.lineHeight")}>
          <Choices id="line" options={LINE_HEIGHTS} value={() => s()?.lineHeight} label={(v) => `${v}`} pick={(lineHeight) => set({ lineHeight })} />
        </Section>
        <Section title={t("style.gap")}>
          <Choices id="gap" options={GAPS} value={() => s()?.gap} label={(v) => `${v}×`} pick={(gap) => set({ gap })} />
        </Section>
        <Section title={t("style.code")}>
          <Choices id="code" options={["dark", "light"] as const} value={() => s()?.codeTheme} label={(v) => t(`code.${v}`)} pick={(codeTheme) => set({ codeTheme })} />
        </Section>
        <View>
          <SettingRow label={t("style.macDots")}><Switch checked={s()?.macDots ?? true} onChange={(macDots) => set({ macDots })} label={t("style.macDots")} /></SettingRow>
          <SettingRow label={t("style.linkNotes")} help={t("style.linkNotes.help")}><Switch checked={s()?.linkNotes ?? true} onChange={(linkNotes) => set({ linkNotes })} label={t("style.linkNotes")} /></SettingRow>
          <SettingRow label={t("style.captions")}><Switch checked={s()?.captions ?? true} onChange={(captions) => set({ captions })} label={t("style.captions")} /></SettingRow>
          <SettingRow label={t("style.indent")}><Switch checked={s()?.indent ?? false} onChange={(indent) => set({ indent })} label={t("style.indent")} /></SettingRow>
          <SettingRow label={t("style.justify")}><Switch checked={s()?.justify ?? false} onChange={(justify) => set({ justify })} label={t("style.justify")} /></SettingRow>
        </View>
      </View>
    </Scroll>
  );
}

// ------------------------------------------------------------ publish

const account = resource(() => bg.hasAccount(), { reloadOn: [bg.changed] });
const publishing = signal(false);
const step = signal("");
const result = signal<PublishResult | null>(null);
panel.onPluginMessage<{ progress?: string }>((m) => {
  if (typeof m?.progress === "string") step.set(m.progress);
});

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

function PublishTab() {
  return (
    <Scroll class="flex-1">
      <View class="gap-4 p-4">
        {account() === false ? <Alert type="warning" title={t("account.missing")} message={t("account.missing.help")} /> : null}
        <MetaField label={t("meta.title")} field="title" limit={LIMITS.title} />
        <MetaField label={t("meta.author")} field="author" limit={LIMITS.author} placeholder={t("meta.author.placeholder")} />
        <MetaField label={t("meta.digest")} field="digest" limit={LIMITS.digest} placeholder={t("meta.digest.placeholder")} />
        <MetaField label={t("meta.source")} field="source" placeholder={t("meta.source.placeholder")} />
        <View class="gap-1">
          <Text size="sm" tone="muted">{t("meta.cover")}</Text>
          <Text size="sm" tone={article()?.cover ? undefined : "danger"}>{article()?.cover ?? t("meta.cover.none")}</Text>
        </View>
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
  const notes = () => (a()?.warnings ?? []).map((w) => t(`warning.${w}`));
  const missing = () => a()?.images.filter((i) => i.kind === "missing").length ?? 0;
  return (
    <View class="px-4 py-2 gap-0.5 border-t border-border">
      <Text size="xs" tone="muted">{t("status.words", { count: a()?.words ?? 0 })}</Text>
      {missing() ? <Text size="xs" tone="danger">{t("status.missing", { count: missing() })}</Text> : null}
      {notes().map((n) => <Text size="xs" tone="faint">{n}</Text>)}
    </View>
  );
}

function Wechat() {
  return (
    <View class="flex-1 bg-background">
      <Row justify="between" className="px-3 py-2 border-b border-border">
        <Row gap={4}>
          {(["preview", "style", "publish"] as const).map((k) => (
            <Choice label={t(`tab.${k}`)} on={() => tab() === k} onPress={() => tab.set(k)} testID={`tab-${k}`} />
          ))}
        </Row>
        <Button variant="primary" label={copying() ? t("copy.busy") : t("copy.label")} disabled={!article() || copying()} onPress={() => void copy()} testID="copy" />
      </Row>
      {article.error() ? (
        <Empty title={t("failed")} text={String(article.error())} />
      ) : article() === null ? (
        <Empty title={t("empty.title")} text={t("empty.text")} />
      ) : (
        <View class="flex-1">
          <View class="flex-1" classList={{ hidden: tab() !== "preview" }}>
            <Preview />
          </View>
          {tab() === "style" ? <StyleTab /> : null}
          {tab() === "publish" ? <PublishTab /> : null}
          {tab() === "preview" ? <Status /> : null}
        </View>
      )}
    </View>
  );
}

mount(Wechat);
