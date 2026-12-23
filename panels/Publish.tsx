/** @jsxImportSource nsh */
// The publish panel: the open note as the picked platform shows it, its
// look, and the way there. The plugin (App.tsx) follows the note and draws
// it; each platform's parts are in ui/<platform>.tsx.
import { Text as NshText, View, computed, effect, mount } from "nsh";
import type { JSX } from "nsh/jsx-runtime";

import { t } from "atomd";
import { Empty, Row, uiText } from "atomd/panel";
import { PLATFORMS, type PlatformId } from "../src/note";
import { bg, doc, platform, tab } from "../ui/state";
import * as wechat from "../ui/wechat";
import * as xhs from "../ui/xhs";

type Parts = { Preview: () => unknown; StyleTab: () => unknown; PublishTab: () => unknown; Status: () => unknown; Action: () => unknown };
/** Each platform's parts of the panel. */
const PARTS: Record<PlatformId, Parts> = { wechat, xhs };

/** Part `name` of the shown platform. Drawn once: what holds it draws it
 * again when the platform changes. */
function Part(props: { name: keyof Parts }) {
  const C = PARTS[platform()][props.name] as () => JSX.Element;
  return <C />;
}

// The plugin draws for the platform the panel shows.
effect(() => void bg.show(platform()));

/** Where the note goes: the platforms by name, the shown one marked. A
 * level above the tabs, so drawn unlike them. */
function Platforms() {
  return (
    <Row gap={14}>
      {PLATFORMS.map((p) => (
        <View
          class="py-1 gap-1"
          onPress={() => {
            platform.set(p);
            void bg.pick(p);
          }}
          role="radio"
          accessibilityState={{ checked: platform() === p }}
          testID={`platform-${p}`}
        >
          <NshText class={platform() === p ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"} style={{ fontSize: uiText(15) }}>
            {t(`platform.${p}`)}
          </NshText>
          <View class="h-[2px] rounded-full" classList={{ "bg-foreground": platform() === p }} />
        </View>
      ))}
    </Row>
  );
}

/** A few options side by side, one pressed: the tabs. */
function Switch<T extends string>(props: { options: readonly T[]; value: () => T; pick: (v: T) => void; label: (v: T) => string; role: "tab"; id: string }) {
  return (
    <Row gap={2} className="self-start p-0.5 rounded-(--radius-ui) bg-muted">
      {props.options.map((k) => (
        <View
          class="h-6 px-2.5 items-center justify-center rounded-(--radius-sm)"
          classList={{ "bg-background shadow-sm": props.value() === k, "hover:bg-hover": props.value() !== k }}
          onPress={() => props.pick(k)}
          role={props.role}
          accessibilityState={{ selected: props.value() === k }}
          testID={`${props.id}-${k}`}
        >
          <NshText class={props.value() === k ? "text-foreground" : "text-muted-foreground"} style={{ fontSize: uiText(12) }}>{props.label(k)}</NshText>
        </View>
      ))}
    </Row>
  );
}

/** What the panel's body shows. Only a change of it draws the body anew:
 * a new render of the note goes into the preview that is there, which
 * keeps its place (drawing it anew would load a new web view each time). */
const body = computed(() => {
  if (doc.error()) return "failed";
  const d = doc();
  return d === null ? "empty" : (d?.platform ?? platform());
});

function Publish() {
  return (
    <View class="flex-1 bg-background">
      <View class="px-3 py-2 gap-2 border-b border-border">
        <Row justify="between" gap={8}>
          {PLATFORMS.length > 1 ? (
            <Platforms />
          ) : <View />}
          {body() === "empty" || body() === "failed" ? null : <Part name="Action" />}
        </Row>
        <Switch id="tab" role="tab" options={["preview", "style", "publish"] as const} value={tab} pick={(k) => tab.set(k)} label={(k) => t(`tab.${k}`)} />
      </View>
      {body() === "failed" ? (
        <Empty title={t("failed")} text={String(doc.error())} />
      ) : body() === "empty" ? (
        <Empty title={t("empty.title")} text={t("empty.text")} />
      ) : (
        <View class="flex-1">
          {/* The preview stays while the look changes under it: every
              change shows at once. */}
          <View classList={{ "flex-1": tab() === "preview", "h-[44%]": tab() === "style", hidden: tab() === "publish" }}>
            <Part name="Preview" />
          </View>
          {tab() === "style" ? <View class="flex-1 border-t border-border"><Part name="StyleTab" /></View> : null}
          {tab() === "publish" ? <Part name="PublishTab" /> : null}
          {tab() === "preview" ? <Part name="Status" /> : null}
        </View>
      )}
    </View>
  );
}

mount(Publish);
