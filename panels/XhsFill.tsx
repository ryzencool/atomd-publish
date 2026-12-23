/** @jsxImportSource nsh */
// The fill tab: 小红书's creator page, signed in by the user once, with a
// note's cards, title and text filled in. The user looks it over and
// presses 发布 there; nothing here publishes.
//
// Every fill starts over: the note read again, its pictures made again,
// the page loaded again. The publish panel asks for one (`{fill: path}`),
// and so does 重新填写.
import { Clipboard, Text as NshText, View, WebView, effect, mount, signal } from "nsh";
import type { WebViewRef } from "nsh";

import { call, connect, panel, t } from "atomd";
import { Button, Row, uiText } from "atomd/panel";
import type { XhsDoc } from "../App";
import { XHS_LIMITS } from "../src/xhs";
import { Cards, pictures } from "../ui/xhs-cards";
import { CREATOR, type FillResult, SAFARI, XHS_HOSTS, fill, push, reset } from "../ui/xhs-fill";
import { SLICE } from "../ui/xhs-page";

const bg = connect<typeof import("../App").api>();

type Phase = "idle" | "cards" | "signin" | "waiting" | "filling" | "done" | "failed";
const phase = signal<Phase>("idle");
const said = signal("");
/** How far making the pictures, then handing them to the page, has got (0–1). */
const progress = signal(0);

/** The note being filled, read for this fill. */
const doc = signal<XhsDoc | null>(null);
/** This fill; an older one's results are dropped. */
let run = 0;
/** The cards as pictures, made for this fill. */
const pics = signal<string[] | null>(null);
/** The creator page shows a new post's editor. */
const onEditor = signal(false);
/** The fill the pictures were started for, and the one filled in. */
let madeFor = 0;
let filledFor = 0;

let cardsView: WebViewRef | null = null;
const cardsReady = signal(false);
let creator: WebViewRef | null = null;
/** The creator page loaded once: a new fill loads it again. */
let loaded = false;

const fail = (text: string) => {
  phase.set("failed");
  said.set(text);
};

async function start(path: string) {
  const my = ++run;
  pics.set(null);
  doc.set(null);
  progress.set(0);
  phase.set("cards");
  said.set(t("xhs.fill.starting"));
  const d = await bg.xhsDoc(path).catch(() => null);
  if (my !== run) return;
  if (!d) return fail(t("xhs.fill.noNote"));
  doc.set(d);
  if (loaded && creator) {
    onEditor.set(false);
    creator.load({ src: CREATOR });
  }
}

async function makePictures(my: number, d: XhsDoc) {
  if (!cardsView || madeFor === my) return;
  madeFor = my;
  try {
    const all = await pictures(cardsView, d, (done, count) => {
      if (my !== run) return;
      said.set(t("xhs.making", { done, count }));
      progress.set((done - 1) / count);
    });
    if (my !== run) return;
    pics.set(all.slice(0, XHS_LIMITS.images));
    if (!onEditor() && phase() === "cards") {
      phase.set("waiting");
      said.set(t("xhs.fill.waiting"));
    }
  } catch (e) {
    if (my === run) fail(t("xhs.fill.failed.cards", { detail: String((e as Error)?.message ?? e) }));
  }
}

async function fillIn(my: number, d: XhsDoc, list: string[]) {
  if (!creator || filledFor === my) return;
  filledFor = my;
  phase.set("filling");
  said.set(t("xhs.fill.filling"));
  progress.set(0);
  try {
    await creator.evaluate(reset);
    const total = list.reduce((n, p) => n + p.length, 0);
    let sent = 0;
    for (let i = 0; i < list.length; i++) {
      for (let from = 0; from < list[i].length; from += SLICE) {
        await creator.evaluate(push(i, list[i].slice(from, from + SLICE)));
        sent += Math.min(SLICE, list[i].length - from);
        progress.set((0.6 * sent) / total);
      }
    }
    const { value } = await creator.evaluate(fill([...d.title].slice(0, XHS_LIMITS.title).join(""), d.body, d.topics), { timeout: 90000 });
    if (my !== run) return;
    const r = value as FillResult;
    if (r?.ok) {
      phase.set("done");
      said.set(t("xhs.fill.done", { count: list.length }));
      if (d.topics.length && (r.topics ?? 0) < d.topics.length) said.set(`${said()} ${t("xhs.fill.topicsLeft", { n: d.topics.length - (r.topics ?? 0) })}`);
    } else {
      fail(t(`xhs.fill.failed.${r?.step ?? "text"}`));
    }
  } catch (e) {
    if (my === run) fail(t("xhs.fill.failed.page", { detail: String((e as Error)?.message ?? e) }));
  }
}

effect(() => {
  const d = doc();
  if (cardsReady() && d) void makePictures(run, d);
});
effect(() => {
  const d = doc();
  const list = pics();
  if (d && list && onEditor()) void fillIn(run, d, list);
});

panel.onPluginMessage<{ fill?: string }>((m) => {
  if (typeof m?.fill === "string") void start(m.fill);
});
const first = ((panel.params.state ?? {}) as { path?: string }).path;
void (first ? Promise.resolve(first) : bg.fillTarget()).then((p) => (p ? start(p) : said.set(t("xhs.fill.noNote"))));

async function copyText() {
  const d = doc();
  if (d) await Clipboard.writeText(d.text);
  void call("atomd.toast.show", { message: t("xhs.copied") });
}

function Fill() {
  return (
    <View class="flex-1 bg-background">
      <Row gap={8} className="px-3 py-2 border-b border-border items-center">
        <View class="flex-1">
          <NshText class={phase() === "failed" ? "text-destructive" : "text-foreground"} style={{ fontSize: uiText(13) }}>
            {said()}
          </NshText>
        </View>
        {phase() === "failed" && doc() ? <Button variant="ghost" label={t("xhs.copyText")} onPress={() => void copyText()} testID="fill-copy" /> : null}
        <Button
          label={t("xhs.fill.again")}
          disabled={phase() === "filling" || phase() === "cards" || !doc()}
          onPress={() => {
            const d = doc();
            if (d) void start(d.path);
          }}
          testID="fill-again"
        />
      </Row>
      {phase() === "cards" || phase() === "filling" ? (
        <View class="h-[2px] bg-muted">
          <View class="h-full bg-primary" style={{ width: `${Math.round(progress() * 100)}%` }} />
        </View>
      ) : null}
      <View class="flex-1 relative">
        {/* The cards are laid out under the page, out of sight, to be saved as pictures. */}
        <View class="absolute left-0 top-0 w-[400px] h-[600px]">
          <Cards
            doc={doc}
            onReady={(w) => {
              cardsView = w;
              cardsReady.set(true);
            }}
          />
        </View>
        <WebView
          class="absolute inset-0"
          src={CREATOR}
          userAgent={SAFARI}
          allowNavigation={XHS_HOSTS}
          ref={(r: WebViewRef) => {
            creator = r;
          }}
          onLoad={(e) => {
            loaded = true;
            const url = e.url ?? "";
            if (/\/login/.test(url)) {
              onEditor.set(false);
              phase.set("signin");
              said.set(t("xhs.fill.signin"));
            } else if (/\/publish\/publish/.test(url)) {
              onEditor.set(true);
            }
          }}
          testID="xhs-creator"
        />
      </View>
    </View>
  );
}

mount(Fill);
