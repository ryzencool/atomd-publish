// What the panel's parts share: the plugin, the note as the shown platform
// draws it, and the panel's own state (its tab, the phone around the preview).
import { effect, signal } from "nsh";
import { connect, panel, resource, view } from "atomd";
import type { PlatformId } from "../src/note";

export const bg = connect<typeof import("../App").api>();
export const doc = resource(() => bg.doc(), { reloadOn: [bg.changed] });

export type Tab = "preview" | "style" | "publish";
const saved = (panel.params.state ?? {}) as { tab?: Tab; shell?: boolean; platform?: PlatformId };
export const tab = signal<Tab>(saved.tab ?? "preview");
/** The preview in a phone. */
export const shell = signal(saved.shell ?? true);
export const platform = signal<PlatformId>(saved.platform ?? "wechat");
effect(() => view.setState({ tab: tab(), shell: shell(), platform: platform() }));

/** What publishing does now, as the plugin says. */
export const step = signal("");

/** The preview showing now: where the editor's scroll goes (block `at`). */
export const preview: { scroll: ((at: number) => void) | null } = { scroll: null };

panel.onPluginMessage<{ progress?: string; scroll?: number; platform?: PlatformId }>((m) => {
  if (typeof m?.progress === "string") step.set(m.progress);
  // The note opened is one shown on another platform last time.
  if (typeof m?.platform === "string") platform.set(m.platform);
  if (typeof m?.scroll === "number") preview.scroll?.(m.scroll);
});
