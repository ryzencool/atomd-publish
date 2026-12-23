/** @jsxImportSource nsh */
// 小红书's side of the panel: the note as 3:4 cards, their look, and the way
// there: the creator page filled in a tab of its own (desktops), or the
// pictures saved and the text copied.
import { Clipboard, Scroll, Text as NshText, View, signal } from "nsh";
import type { WebViewRef } from "nsh";

import { Platform, call, resource, t } from "atomd";
import { Button, Input, Row, Section, Switch, Text, uiText } from "atomd/panel";
import type { XhsDoc } from "../App";
import { XHS_LIMITS } from "../src/xhs";
import { XHS_FONT_STACKS, paperOf } from "../src/xhs/looks";
import { DEFAULT_XHS_STYLE, XHS_COLORS, XHS_FONTS, XHS_LINE_HEIGHTS, XHS_SIZES, XHS_THEMES, type XhsStyle, type XhsThemeId } from "../src/xhs/style";
import { type Children, Cover, Group, Line, MetaField, Segmented, Stepper } from "./parts";
import { bg, doc, preview, tab } from "./state";
import { Cards, pictures } from "./xhs-cards";

/** The shown note, when 小红书 draws it. */
const xhs = (): XhsDoc | null => {
  const d = doc();
  return d?.platform === "xhs" ? d : null;
};
const style = resource(() => bg.xhsStyle());
const set = (next: Partial<XhsStyle>) => style.change(() => ({ ...style()!, ...next }), () => bg.setXhsStyle(next));

/** How many cards the preview laid out. */
const count = signal(0);
/** The preview's web view: what scrolls with the editor, and what saves the pictures. */
let shown: WebViewRef | null = null;

preview.scroll = (at) => {
  if (shown && tab() !== "publish") shown.injectJavaScript(`window.__scroll(${at});true;`);
};

// ------------------------------------------------------------ preview

export function Preview() {
  return (
    <Cards
      doc={xhs}
      onReady={(w) => {
        shown = w;
      }}
      onScroll={(at) => void bg.previewScrolled(at)}
      onCount={(n) => count.set(n)}
      testID="xhs-preview"
    />
  );
}

export function Status() {
  const d = () => xhs();
  const over = (n: number, limit: number) => (n > limit ? "danger" : "faint");
  return (
    <Row gap={10} className="px-3 py-1.5 border-t border-border flex-wrap">
      <Text size="xs" tone={over(count(), XHS_LIMITS.images)}>{t("xhs.cards", { count: count() })}</Text>
      <Text size="xs" tone={over([...(d()?.title ?? "")].length, XHS_LIMITS.title)}>{t("xhs.titleCount", { n: [...(d()?.title ?? "")].length, limit: XHS_LIMITS.title })}</Text>
      <Text size="xs" tone={over([...(d()?.text ?? "")].length, XHS_LIMITS.text)}>{t("xhs.textCount", { n: [...(d()?.text ?? "")].length, limit: XHS_LIMITS.text })}</Text>
    </Row>
  );
}

// ------------------------------------------------------------ the way there

const busy = signal("");

async function copyText() {
  const d = xhs();
  if (!d) return;
  const done = await Clipboard.writeText(d.text);
  void call("atomd.toast.show", { message: t(done === "failed" ? "copy.failed" : "xhs.copied") });
}

/** What of `d` 小红书 won't take as it is; nothing when it fits. */
function over(d: XhsDoc): string[] {
  const out: string[] = [];
  const title = [...d.title].length;
  const text = [...d.text].length;
  if (title > XHS_LIMITS.title) out.push(t("xhs.over.title", { n: title, limit: XHS_LIMITS.title }));
  if (count() > XHS_LIMITS.images) out.push(t("xhs.over.images", { n: count(), limit: XHS_LIMITS.images }));
  if (text > XHS_LIMITS.text) out.push(t("xhs.over.text", { n: text, limit: XHS_LIMITS.text }));
  return out;
}

/** Fills the creator page, in its tab, with the note as it is now. */
async function fill() {
  const d = xhs();
  if (!d) return;
  const lines = over(d);
  if (lines.length) {
    const go = await call("atomd.dialog.confirm", { title: t("xhs.over"), message: lines.join("\n"), confirmLabel: t("xhs.over.go") });
    if (!go) return;
  }
  await bg.fillXhs(d.path);
}

const two = (n: number) => String(n).padStart(2, "0");

/** Saves the cards as pictures in a folder beside the note. */
async function save() {
  const d = xhs();
  if (!d || !shown || busy()) return;
  busy.set(t("xhs.making", { done: 0, count: count() }));
  try {
    const pics = await pictures(shown, d, (done, n) => busy.set(t("xhs.making", { done, count: n })));
    const dir = d.path.includes("/") ? d.path.slice(0, d.path.lastIndexOf("/") + 1) : "";
    const folder = `${dir}${d.path.split("/").pop()!.replace(/\.(md|markdown)$/i, "")} ${t("xhs.folder")}`;
    await call("atomd.vault.createFolder", { path: folder }).catch(() => {});
    for (let i = 0; i < pics.length; i++) {
      const path = `${folder}/${two(i + 1)}.png`;
      const data = pics[i].slice(pics[i].indexOf(",") + 1);
      await call("atomd.vault.create", { path, data }).catch(() => call("atomd.vault.write", { path, data }));
    }
    void call("atomd.toast.show", { message: t("xhs.saved", { count: pics.length, folder }) });
  } catch (e) {
    void call("atomd.toast.show", { message: t("xhs.saveFailed", { detail: String((e as Error)?.message ?? e) }) });
  } finally {
    busy.set("");
  }
}

/** The header's action: fill the creator page on a desktop, else copy the text. */
export function Action() {
  return Platform.isDesktop ? (
    <Button variant="primary" label={t("xhs.fill")} disabled={!xhs()} onPress={() => void fill()} testID="xhs-fill" />
  ) : (
    <Button variant="primary" label={t("xhs.copyText")} disabled={!xhs()} onPress={() => void copyText()} testID="xhs-copy" />
  );
}

export function PublishTab() {
  const d = () => xhs();
  return (
    <Scroll class="flex-1">
      <View class="gap-4 p-4">
        <Cover aspect={3 / 4} titleCard />
        <MetaField label={t("meta.title")} field="xhs_title" read={() => d()?.title ?? ""} limit={XHS_LIMITS.title} />
        <View class="gap-1">
          <Row justify="between">
            <Text size="sm" tone="muted">{t("xhs.text")}</Text>
            <Text size="xs" tone={[...(d()?.text ?? "")].length > XHS_LIMITS.text ? "danger" : "faint"}>{`${[...(d()?.text ?? "")].length}/${XHS_LIMITS.text}`}</Text>
          </Row>
          <View class="rounded-lg border border-border px-3 py-2 max-h-48 overflow-hidden">
            <NshText class="text-foreground" style={{ fontSize: uiText(13), numberOfLines: 9 }}>{d()?.text ?? ""}</NshText>
          </View>
          <Text size="xs" tone="faint">{t(d()?.ownText ? "xhs.text.own" : "xhs.text.help")}</Text>
        </View>
        <Row gap={8} className="flex-wrap">
          {Platform.isDesktop ? <Button variant="primary" label={t("xhs.fill")} disabled={!d()} onPress={fill} testID="xhs-fill-2" /> : null}
          <Button label={busy() || t("xhs.save")} disabled={!d() || !!busy()} onPress={() => void save()} testID="xhs-save" />
          <Button variant="ghost" label={t("xhs.copyText")} disabled={!d()} onPress={() => void copyText()} testID="xhs-copy-2" />
        </Row>
      </View>
    </Scroll>
  );
}

// ------------------------------------------------------------ style

const themes = resource(() => bg.xhsThemes(), { reloadOn: [bg.changed] });

/** A small 3:4 card in theme `id`: its paper, a title, a few lines. */
function MiniCard(props: { id: XhsThemeId }) {
  const p = paperOf(props.id);
  const a = () => style()?.color ?? DEFAULT_XHS_STYLE.color;
  const serif = props.id === "magazine";
  return (
    <View class="w-full h-full p-2 gap-1.5" style={{ backgroundColor: p.paper }}>
      {props.id === "magazine" ? <View class="h-1 self-stretch" style={{ backgroundColor: a() }} /> : null}
      {props.id === "plain" ? <View class="w-4 h-1 rounded-full" style={{ backgroundColor: a() }} /> : null}
      <NshText style={{ fontSize: 10, fontWeight: "800", color: props.id === "night" ? "#ffffff" : p.ink, fontFamily: serif ? XHS_FONT_STACKS.serif : undefined }}>{t("theme.sample")}</NshText>{/* atomd-allow-color atomd-allow-font */}
      {props.id === "cream" ? <View class="w-8 h-1 -mt-1.5" style={{ backgroundColor: `${a()}55` }} /> : null}
      {(["100%", "82%", "92%", "70%"] as const).map((w) => (
        <View class="h-0.5 rounded-full" style={{ width: w, backgroundColor: p.muted, opacity: 0.45 }} />
      ))}
    </View>
  );
}

function ThemeCard(props: { label: string; on: () => boolean; onPress: () => void; testID: string; children?: Children }) {
  return (
    <View class="w-[66px] gap-1.5 items-center" onPress={props.onPress} role="radio" accessibilityLabel={props.label} accessibilityState={{ checked: props.on() }} testID={props.testID}>
      <View class="w-full p-0.5 rounded-xl border-2" classList={{ "border-foreground": props.on(), "border-transparent": !props.on() }}>
        <View class="w-full rounded-lg border border-border overflow-hidden" style={{ aspectRatio: 3 / 4 }}>{props.children}</View>
      </View>
      <NshText class={props.on() ? "text-foreground font-medium" : "text-muted-foreground"} style={{ fontSize: uiText(12), numberOfLines: 1 }}>{props.label}</NshText>
    </View>
  );
}

async function addTheme() {
  const id = await call("atomd.dialog.pick", {
    title: t("theme.add"),
    items: [
      { id: "blank", label: t("theme.new"), detail: t("xhs.theme.new.detail"), icon: "file-text" },
      { id: "clipboard", label: t("theme.import"), detail: t("xhs.theme.import.detail"), icon: "paste" },
    ],
  }).catch(() => null);
  if (!id) return;
  let css: string | undefined;
  if (id === "clipboard") {
    css = (await Clipboard.readText().catch(() => "")).trim();
    if (!css) {
      void call("atomd.toast.show", { message: t("theme.import.empty") });
      return;
    }
  }
  await bg.newXhsTheme(css);
  style.reload();
  themes.reload();
}

function Gallery() {
  const files = () => themes()?.files ?? [];
  const template = () => style()?.template ?? null;
  return (
    <View class="gap-2">
      <Row gap={10} className="flex-wrap">
        {XHS_THEMES.map((id) => (
          <ThemeCard label={t(`xhs.theme.${id}`)} on={() => !template() && style()?.theme === id} onPress={() => set({ theme: id, template: null })} testID={`xhs-theme-${id}`}>
            <MiniCard id={id} />
          </ThemeCard>
        ))}
        {files().map((f) => (
          <ThemeCard label={f.name.replace(/\.(css|md|markdown)$/i, "")} on={() => template() === f.name} onPress={() => set({ template: f.name })} testID={`xhs-template-${f.name}`}>
            <MiniCard id={style()?.theme ?? "cream"} />
          </ThemeCard>
        ))}
        <View class="w-[66px] gap-1.5 items-center" onPress={() => void addTheme()} role="button" accessibilityLabel={t("theme.add")} testID="xhs-theme-add">
          <View class="w-full rounded-xl border border-dashed border-border items-center justify-center hover:bg-accent" style={{ aspectRatio: 3 / 4 }}>
            <NshText class="text-muted-foreground" style={{ fontSize: uiText(20) }}>+</NshText>
          </View>
          <NshText class="text-muted-foreground" style={{ fontSize: uiText(12) }}>{t("theme.add")}</NshText>
        </View>
      </Row>
      {template() ? (
        <Row gap={6} className="items-center">
          <View class="flex-1">
            <Text size="xs" tone="faint">{t("theme.from", { path: `${themes()?.folder ?? ""}/${template()}` })}</Text>
          </View>
          <NshText class="text-xs text-foreground underline" onPress={() => void bg.editXhsTheme(template()!)} testID="xhs-theme-edit">{t("theme.edit")}</NshText>
        </Row>
      ) : null}
    </View>
  );
}

/** The signature, written as it is typed. */
function Signature() {
  const value = signal<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (
    <Input
      value={value() ?? style()?.signature ?? ""}
      placeholder={t("xhs.signature.placeholder")}
      onChange={(v) => {
        value.set(v);
        clearTimeout(timer);
        timer = setTimeout(() => void set({ signature: v }).then(() => value.set(null)), 500);
      }}
    />
  );
}

const resetKnobs = () => {
  const { theme: _t, template: _p, signature: _s, ...knobs } = DEFAULT_XHS_STYLE;
  set(knobs);
};

export function StyleTab() {
  const s = () => style();
  return (
    <Scroll class="flex-1">
      <View class="gap-5 p-4">
        <Section title={t("style.theme")}>
          <Gallery />
        </Section>
        <Section title={t("style.color")}>
          <Row gap={8} className="flex-wrap">
            {XHS_COLORS.map((c) => (
              <View
                class="w-7 h-7 rounded-full items-center justify-center border-2"
                classList={{ "border-foreground": s()?.color.toLowerCase() === c.hex.toLowerCase(), "border-transparent": s()?.color.toLowerCase() !== c.hex.toLowerCase() }}
                onPress={() => set({ color: c.hex })}
                role="radio"
                accessibilityLabel={t(`xhs.color.${c.id}`)}
                accessibilityState={{ checked: s()?.color.toLowerCase() === c.hex.toLowerCase() }}
                testID={`xhs-color-${c.id}`}
              >
                <View class="w-5 h-5 rounded-full" style={{ backgroundColor: c.hex }} />
              </View>
            ))}
          </Row>
        </Section>
        <Group title={t("style.group.text")}>
          <Line label={t("style.font")}>
            <Segmented id="xhs-font" options={XHS_FONTS} value={() => s()?.font} label={(v) => t(`font.${v}`)} pick={(font) => set({ font })} />
          </Line>
          <Line label={t("style.size")}>
            <Stepper id="xhs-size" label={t("style.size")} steps={XHS_SIZES} value={() => s()?.size} show={(v) => `${v}px`} pick={(size) => set({ size })} />
          </Line>
          <Line label={t("style.lineHeight")} last>
            <Stepper id="xhs-line" label={t("style.lineHeight")} steps={XHS_LINE_HEIGHTS} value={() => s()?.lineHeight} show={(v) => `${v}`} pick={(lineHeight) => set({ lineHeight })} />
          </Line>
        </Group>
        <Group title={t("xhs.group.cards")}>
          <Line label={t("xhs.pageByH2")} help={t("xhs.pageByH2.help")}>
            <Switch checked={s()?.pageByH2 ?? true} onChange={(pageByH2) => set({ pageByH2 })} label={t("xhs.pageByH2")} />
          </Line>
          <Line label={t("xhs.pageNumbers")}>
            <Switch checked={s()?.pageNumbers ?? true} onChange={(pageNumbers) => set({ pageNumbers })} label={t("xhs.pageNumbers")} />
          </Line>
          <View class="gap-1.5 py-2">
            <NshText class="text-foreground" style={{ fontSize: uiText(13) }}>{t("xhs.signature")}</NshText>
            <Signature />
          </View>
        </Group>
        <Row>
          <Button variant="ghost" label={t("style.reset")} onPress={resetKnobs} testID="xhs-style-reset" />
        </Row>
      </View>
    </Scroll>
  );
}
