/** @jsxImportSource nsh */
// Parts every platform's panel uses: vault images as data URLs, the cover
// picker, property fields, and a few controls.
import { Image, Picker, Scroll, Text as NshText, View, computed, signal } from "nsh";
import type { JSX } from "nsh/jsx-runtime";

import { call, t } from "atomd";
import { Input, Row, Section, Text, uiText } from "atomd/panel";
import { bg, doc } from "./state";

export type Children = JSX.Element | JSX.Element[] | string | number | null | undefined | false;

// ------------------------------------------------------------ images

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif" };
/** A vault image as a data: URL, read once per file version. */
const dataUrls = new Map<string, Promise<string | null>>();
export function dataUrl(path: string): Promise<string | null> {
  let p = dataUrls.get(path);
  if (!p) {
    p = call("atomd.vault.read", { path, encoding: "base64" })
      .then((f) => `data:${MIME[path.split(".").pop()!.toLowerCase()] ?? "image/png"};base64,${f.data ?? ""}`)
      .catch(() => null);
    dataUrls.set(path, p);
  }
  return p;
}

/** Vault images shown small, as data: URLs once read. */
const thumbs = signal<Record<string, string>>({});
export function thumb(path: string): string | undefined {
  const u = thumbs()[path];
  if (u === undefined) void dataUrl(path).then((d) => d && thumbs.set({ ...thumbs(), [path]: d }));
  return u;
}

/** `bytes` as base64, a chunk at a time (no argument list too long). */
export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ------------------------------------------------------------ cover

// What the cover strip shows: the cover and the note's images, which
// change seldom while typing, so the strip is drawn again only then.
const cover = computed(() => doc()?.cover ?? null);
const coverAuto = computed(() => doc()?.coverAuto ?? true);
const noteImages = computed(() => [...new Set((doc()?.images ?? []).flatMap((s) => (s.kind === "file" ? [s.path] : [])))].join("\n"));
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
function Thumb(props: { path: string; on: () => boolean }) {
  return (
    <View
      class="relative w-16 h-16 rounded-md overflow-hidden border-2 bg-muted"
      classList={{ "border-foreground": props.on(), "border-transparent": !props.on() }}
      onPress={() => void bg.setCover(props.path)}
      accessibilityLabel={props.path.split("/").pop()}
      testID={`cover-${props.path}`}
    >
      <Image src={thumb(props.path)} class="absolute inset-0" style={{ objectFit: "cover" }} />
    </View>
  );
}

/** The cover as the platform crops it (`aspect`, width / height), and what
 * to pick it from: the note's images, or one from the device. With
 * `titleCard`, no cover picked means a card of the title, not the first image. */
export function Cover(props: { aspect: number; help?: string; titleCard?: boolean }) {
  const auto = () => coverAuto() || !cover();
  const showTitle = () => !!props.titleCard && auto();
  return (
    <View class="gap-2">
      <Row gap={8} className="items-center">
        <View class="flex-1">
          <Text size="sm" tone="muted">{t("meta.cover")}</Text>
        </View>
        {auto() && (cover() || props.titleCard) ? <Text size="xs" tone="faint">{t(props.titleCard ? "cover.auto.title" : "cover.auto")}</Text> : null}
        {!auto() ? (
          <NshText class="text-xs text-muted-foreground underline" onPress={() => void bg.setCover(null)} testID="cover-auto">
            {t(props.titleCard ? "cover.useTitle" : "cover.useFirst")}
          </NshText>
        ) : null}
      </Row>
      <View
        class="relative rounded-lg overflow-hidden bg-muted items-center justify-center"
        // A tall cover would fill the panel: it shows at the width of a phone's grid.
        style={props.aspect < 1 ? { width: 180, aspectRatio: props.aspect } : { width: "100%", aspectRatio: props.aspect }}
      >
        {showTitle() ? (
          <Text size="sm" tone="muted">{doc()?.title ?? ""}</Text>
        ) : cover() ? (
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
          {noteImages() ? noteImages().split("\n").map((p) => <Thumb path={p} on={() => !showTitle() && cover() === p} />) : null}
          {cover() && !noteImages().split("\n").includes(cover()!) ? <Thumb path={cover()!} on={() => !showTitle()} /> : null}
        </Row>
      </Scroll>
      {props.help ? <Text size="xs" tone="faint">{props.help}</Text> : null}
    </View>
  );
}

// ------------------------------------------------------------ properties

/** A property of the note, written into its front matter as it is typed;
 * `read` is what the shown note says now. */
export function MetaField(props: { label: string; field: string; read: () => string; limit?: number; placeholder?: string }) {
  const value = signal<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shown = () => value() ?? props.read();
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

// ------------------------------------------------------------ controls

/** A few options side by side, one picked, as a segmented control. */
export function Segmented<T extends string | number>(props: { options: readonly T[]; value: () => T | undefined; label: (v: T) => string; pick: (v: T) => void; id: string }) {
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
export function Stepper<T extends number>(props: { steps: readonly T[]; value: () => T | undefined; show: (v: T) => string; pick: (v: T) => void; id: string; label: string }) {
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
export function Group(props: { title: string; children?: Children }) {
  return (
    <Section title={props.title}>
      <View class="rounded-lg border border-border px-3">{props.children}</View>
    </Section>
  );
}

/** One row of a group: its label on the left, its control on the right. */
export function Line(props: { label: string; help?: string; last?: boolean; children?: Children }) {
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
