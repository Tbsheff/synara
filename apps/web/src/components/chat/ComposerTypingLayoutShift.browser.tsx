import "../../index.css";

import type { LegendListRef } from "@legendapp/list/react";
import { ThreadId } from "@synara/contracts";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { ComposerPromptEditor, type ComposerPromptEditorHandle } from "../ComposerPromptEditor";
import { ChatComposerFooter } from "./ChatComposerFooter";
import { ComposerCommandMenu, type ComposerCommandItem } from "./ComposerCommandMenu";
import { ComposerExtrasTrigger } from "./ComposerExtrasTrigger";
import { composerTranscriptBottomInsetPx, useComposerOverlayHeight } from "./composerOverlay";
import {
  CHAT_COLUMN_GUTTER_CLASS_NAME,
  COMPOSER_COMMAND_MENU_FLOATING_WRAPPER_CLASS_NAME,
  COMPOSER_EDITOR_PADDING_CLASS_NAME,
  COMPOSER_INPUT_SHELL_CLASS_NAME,
  COMPOSER_INPUT_SURFACE_CLASS_NAME,
} from "./composerPickerStyles";
import { useChatTranscriptScroll } from "./useChatTranscriptScroll";

const THREAD_ID = ThreadId.makeUnsafe("thread-cls-probe");
const EMPTY_TIMELINE: [] = [];

const SAMPLE_SLASH_ITEMS: ComposerCommandItem[] = [
  {
    id: "slash-plan",
    type: "slash-command",
    command: "plan",
    label: "Plan",
    description: "Switch to plan mode",
    source: "app",
  },
  {
    id: "slash-review",
    type: "slash-command",
    command: "review",
    label: "Review",
    description: "Review local changes",
    source: "app",
  },
];

interface ShiftEntry {
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly sources: string[];
}

interface Snapshot {
  readonly label: string;
  readonly surfaceTop: number;
  readonly surfaceHeight: number;
  readonly surfaceWidth: number;
  readonly editorLeft: number;
  readonly editorTop: number;
  readonly editorWidth: number;
  readonly editorHeight: number;
  readonly textBaselineTop: number | null;
  readonly leadingLeft: number | null;
  readonly leadingTop: number | null;
  readonly rightLeft: number | null;
  readonly rightTop: number | null;
  readonly rightWidth: number | null;
  readonly statusTop: number | null;
  readonly transcriptGapFromEnd: number;
  readonly heroTop: number | null;
}

const waitFrames = (count = 4) =>
  new Promise<void>((resolve) => {
    const step = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
    step(count);
  });

function installLayoutShiftObserver() {
  const entries: ShiftEntry[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const raw of list.getEntries()) {
      const entry = raw as PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: Array<{ node?: Node | null }>;
      };
      entries.push({
        value: entry.value,
        hadRecentInput: entry.hadRecentInput,
        sources: (entry.sources ?? []).map((src) => {
          const el = src.node instanceof HTMLElement ? src.node : null;
          if (!el) return "unknown";
          return (
            el.getAttribute("data-testid") ??
            (el.hasAttribute("data-chat-composer-surface")
              ? "surface"
              : el.hasAttribute("data-chat-composer-actions")
                ? "actions-right"
                : el.hasAttribute("data-chat-composer-leading")
                  ? "leading"
                  : el.tagName.toLowerCase())
          );
        }),
      });
    }
  });
  observer.observe({ type: "layout-shift", buffered: false });
  return {
    read: () => ({
      cls: entries.filter((e) => !e.hadRecentInput).reduce((sum, e) => sum + e.value, 0),
      rawShift: entries.reduce((sum, e) => sum + e.value, 0),
      count: entries.length,
      entries: [...entries],
    }),
    disconnect: () => observer.disconnect(),
  };
}

function captureSnapshot(label: string): Snapshot {
  const surface = document.querySelector<HTMLElement>("[data-chat-composer-surface]")!;
  const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
  const placeholder = document.querySelector<HTMLElement>('[data-testid="composer-placeholder"]');
  const leading = document.querySelector<HTMLElement>("[data-chat-composer-leading]");
  const right = document.querySelector<HTMLElement>('[data-chat-composer-actions="right"]');
  const status = document.querySelector<HTMLElement>("[data-chat-composer-status-row]");
  const transcript = document.querySelector<HTMLElement>('[data-testid="transcript"]');
  const hero = document.querySelector<HTMLElement>('[data-testid="empty-landing-heading"]');

  const sRect = surface.getBoundingClientRect();
  const eRect = editor.getBoundingClientRect();
  let textBaselineTop: number | null = null;
  if (placeholder) {
    const range = document.createRange();
    range.selectNodeContents(placeholder);
    const r = range.getBoundingClientRect();
    textBaselineTop = r.height > 0 ? r.top : placeholder.getBoundingClientRect().top;
  } else {
    const p = editor.querySelector("p");
    if (p) {
      const range = document.createRange();
      range.selectNodeContents(p);
      const r = range.getBoundingClientRect();
      textBaselineTop = r.height > 0 ? r.top : p.getBoundingClientRect().top;
    }
  }

  return {
    label,
    surfaceTop: Number(sRect.top.toFixed(2)),
    surfaceHeight: Number(sRect.height.toFixed(2)),
    surfaceWidth: Number(sRect.width.toFixed(2)),
    editorLeft: Number(eRect.left.toFixed(2)),
    editorTop: Number(eRect.top.toFixed(2)),
    editorWidth: Number(eRect.width.toFixed(2)),
    editorHeight: Number(eRect.height.toFixed(2)),
    textBaselineTop: textBaselineTop !== null ? Number(textBaselineTop.toFixed(2)) : null,
    leadingLeft: leading ? Number(leading.getBoundingClientRect().left.toFixed(2)) : null,
    leadingTop: leading ? Number(leading.getBoundingClientRect().top.toFixed(2)) : null,
    rightLeft: right ? Number(right.getBoundingClientRect().left.toFixed(2)) : null,
    rightTop: right ? Number(right.getBoundingClientRect().top.toFixed(2)) : null,
    rightWidth: right ? Number(right.getBoundingClientRect().width.toFixed(2)) : null,
    statusTop: status ? Number(status.getBoundingClientRect().top.toFixed(2)) : null,
    transcriptGapFromEnd: transcript
      ? Number(
          (transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop).toFixed(2),
        )
      : 0,
    heroTop: hero ? Number(hero.getBoundingClientRect().top.toFixed(2)) : null,
  };
}

function ComposerHarness({
  width,
  mode = "active",
  showPlanFollowUp = false,
  sendsWhileRunning = false,
  phase = "ready",
  connecting = false,
  withResume = false,
}: {
  width: number;
  mode?: "active" | "empty-landing";
  showPlanFollowUp?: boolean;
  sendsWhileRunning?: boolean;
  phase?: "ready" | "running";
  connecting?: boolean;
  withResume?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const listRef = useRef({
    scrollToEnd: async () => {
      const node = transcriptRef.current;
      if (node) node.scrollTop = node.scrollHeight;
    },
    getScrollableNode: () => transcriptRef.current,
  } as unknown as LegendListRef);
  const [prompt, setPrompt] = useState("");
  const [cursor, setCursor] = useState(0);
  const menuOpen = prompt.startsWith("/");
  const isCenteredEmptyLanding = mode === "empty-landing";

  const { overlayRef, overlayHeightPx } = useComposerOverlayHeight();
  const insetPx = composerTranscriptBottomInsetPx(overlayHeightPx);
  useChatTranscriptScroll({
    activeThreadId: THREAD_ID,
    legendListRef: listRef,
    timelineEntries: EMPTY_TIMELINE,
    hasStreamingAssistantText: false,
    composerTranscriptInsetPx: insetPx,
    isInactiveSplitPane: false,
  });

  const composerForm = (
    <div
      className={
        isCenteredEmptyLanding ? "pointer-events-auto w-full overflow-visible" : "contents"
      }
      data-empty-landing-composer-block={isCenteredEmptyLanding ? "true" : undefined}
    >
      <form
        ref={formRef}
        className="relative z-10 w-full overflow-visible"
        data-chat-composer-form="true"
        data-composer-tray-host=""
      >
        <div className="mx-auto w-full min-w-0 max-w-[46rem]">
          <div
            data-composer-shell=""
            data-composer-tray=""
            className={`${COMPOSER_INPUT_SHELL_CLASS_NAME} ${menuOpen ? "overflow-visible" : ""}`}
          >
            <div
              data-chat-composer-surface=""
              className={`${COMPOSER_INPUT_SURFACE_CLASS_NAME} ${menuOpen ? "overflow-visible" : ""}`}
            >
              <div
                className={`${COMPOSER_EDITOR_PADDING_CLASS_NAME} ${menuOpen ? "overflow-visible" : ""}`}
              >
                {menuOpen ? (
                  <div className={COMPOSER_COMMAND_MENU_FLOATING_WRAPPER_CLASS_NAME}>
                    <ComposerCommandMenu
                      items={SAMPLE_SLASH_ITEMS}
                      resolvedTheme="dark"
                      isLoading={false}
                      triggerKind="slash-command"
                      activeItemId={SAMPLE_SLASH_ITEMS[0]!.id}
                      onHighlightedItemChange={() => {}}
                      onSelect={() => {}}
                    />
                  </div>
                ) : null}
                <ComposerPromptEditor
                  ref={editorRef}
                  value={prompt}
                  cursor={cursor}
                  terminalContexts={[]}
                  disabled={false}
                  placeholder="Do anything in Synara"
                  onRemoveTerminalContext={() => {}}
                  onPaste={() => {}}
                  onChange={(nextValue, nextCursor) => {
                    setPrompt(nextValue);
                    setCursor(nextCursor);
                  }}
                />
              </div>
              <ChatComposerFooter
                layout="block"
                isComposerFooterCompact={width < 620}
                leadingControls={
                  <ComposerExtrasTrigger open={false} panelId="extras" onToggle={() => {}} />
                }
                composerPickerControls={
                  isCenteredEmptyLanding || showPlanFollowUp ? (
                    <span data-testid="picker-control" className="text-ui-sm text-muted-foreground">
                      Claude 4
                    </span>
                  ) : null
                }
                contextMeter={null}
                interactionMode="default"
                resetInteractionMode={() => {}}
                sidebarAction={null}
                voice={{
                  enabled: true,
                  recording: false,
                  starting: false,
                  waitingForAudio: false,
                  transcribing: false,
                  durationLabel: "0:00",
                  waveformLevels: [],
                  onCancel: () => {},
                  onSubmit: () => {},
                  onToggle: () => {},
                }}
                pendingInput={null}
                submission={{
                  phase,
                  busy: false,
                  connecting,
                  expired: false,
                  preparingImages: false,
                  preparingWorktree: false,
                  hasContent: prompt.trim().length > 0,
                  hasPendingUserInputs: false,
                  showPlanFollowUp,
                  hasPrompt: prompt.trim().length > 0,
                  onInterrupt: () => {},
                  onImplementInNewThread: () => {},
                  ...(sendsWhileRunning ? { sendsWhileRunning: true } : {}),
                  ...(withResume ? { onResume: () => {} } : {}),
                }}
              />
            </div>
            {!isCenteredEmptyLanding ? (
              <div
                data-chat-composer-status-row=""
                className="@container flex min-h-8 w-full min-w-0 flex-wrap items-center gap-1 px-0.5 pb-0.5 pt-1"
              >
                <span className="text-ui-sm text-muted-foreground">Full access</span>
                <div className="ml-auto flex min-w-0 shrink items-center gap-2 pr-0.5">
                  <span className="text-ui-sm text-muted-foreground">Claude 4</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </form>
    </div>
  );

  if (isCenteredEmptyLanding) {
    return (
      <div
        style={{ width, height: 700, "--app-font-size-chat": "14px" } as React.CSSProperties}
        className={`relative flex flex-col ${CHAT_COLUMN_GUTTER_CLASS_NAME}`}
      >
        <div className="relative flex min-h-0 flex-1 items-center justify-center pb-36 sm:pb-40">
          <h2 data-testid="empty-landing-heading" className="text-[28px]">
            What should we work on?
          </h2>
        </div>
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 w-full pb-3 sm:pb-4 ${CHAT_COLUMN_GUTTER_CLASS_NAME}`}
        >
          {composerForm}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{ width, height: 700, "--app-font-size-chat": "14px" } as React.CSSProperties}
      className="relative flex flex-col overflow-hidden"
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          data-testid="transcript"
          ref={transcriptRef}
          style={{ height: "100%", overflowY: "auto", paddingBottom: insetPx }}
        >
          <div style={{ height: 1800 }} />
          <div data-testid="last-message" style={{ height: 60, padding: 12 }}>
            Latest assistant message
          </div>
        </div>
      </div>
      <div className="relative z-10 w-full shrink-0">
        <div
          ref={overlayRef}
          className="pointer-events-none absolute inset-x-0 bottom-full w-full overflow-visible px-5"
        >
          <div className="pointer-events-auto">{composerForm}</div>
        </div>
        <div data-chat-composer-bottom-gap="" className="pb-1.5" />
      </div>
    </div>
  );
}

function expectZeroGeometryDelta(baseline: Snapshot, current: Snapshot) {
  expect(current.surfaceTop).toBe(baseline.surfaceTop);
  expect(current.surfaceHeight).toBe(baseline.surfaceHeight);
  expect(current.surfaceWidth).toBe(baseline.surfaceWidth);
  expect(current.editorLeft).toBe(baseline.editorLeft);
  expect(current.editorTop).toBe(baseline.editorTop);
  expect(current.editorWidth).toBe(baseline.editorWidth);
  expect(current.editorHeight).toBe(baseline.editorHeight);
  expect(current.textBaselineTop).toBe(baseline.textBaselineTop);
  expect(current.leadingLeft).toBe(baseline.leadingLeft);
  expect(current.leadingTop).toBe(baseline.leadingTop);
  expect(current.rightLeft).toBe(baseline.rightLeft);
  expect(current.rightTop).toBe(baseline.rightTop);
  expect(current.rightWidth).toBe(baseline.rightWidth);
  expect(current.statusTop).toBe(baseline.statusTop);
  expect(current.transcriptGapFromEnd).toBeLessThanOrEqual(1);
}

describe("Composer typing layout shift stability", () => {
  beforeEach(async () => {
    await page.viewport(1400, 800);
  });
  afterEach(cleanup);

  for (const width of [1280, 520]) {
    it(`keeps 0.000 CLS and 0px shift across empty -> typing -> 2-line wrap -> slash popover -> backspace at ${width}px`, async () => {
      await render(<ComposerHarness width={width} />);
      const transcript = document.querySelector<HTMLElement>('[data-testid="transcript"]')!;
      transcript.scrollTop = transcript.scrollHeight;
      await waitFrames(6);

      const obs = installLayoutShiftObserver();
      const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      editor.focus();
      await waitFrames(4);

      const s0 = captureSnapshot("0:empty");

      await userEvent.keyboard("a");
      await waitFrames(4);
      const s1 = captureSnapshot("1:one-char");
      expectZeroGeometryDelta(s0, s1);

      await userEvent.keyboard(" quick brown fox jumps over the lazy dog");
      await waitFrames(4);
      const s2 = captureSnapshot("2:mid-line");
      expectZeroGeometryDelta(s0, s2);

      await userEvent.keyboard("{Shift>}{Enter}{/Shift}second line in composer");
      await waitFrames(4);
      const s3 = captureSnapshot("3:two-lines");
      expectZeroGeometryDelta(s0, s3);

      await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
      await waitFrames(4);
      const s4 = captureSnapshot("4:back-to-empty");
      expectZeroGeometryDelta(s0, s4);

      await userEvent.keyboard("/pl");
      await waitFrames(4);
      const s5 = captureSnapshot("5:slash-popover");
      expectZeroGeometryDelta(s0, s5);

      await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
      await waitFrames(4);
      const s6 = captureSnapshot("6:popover-closed");
      expectZeroGeometryDelta(s0, s6);

      const shifts = obs.read();
      obs.disconnect();
      expect(shifts.cls).toBe(0);
      expect(shifts.rawShift).toBe(0);
    });

    it(`preserves editor width, footer slot, and bottom scroll anchor when growing past 200px and shrinking back at ${width}px`, async () => {
      await render(<ComposerHarness width={width} />);
      const transcript = document.querySelector<HTMLElement>('[data-testid="transcript"]')!;
      transcript.scrollTop = transcript.scrollHeight;
      await waitFrames(6);

      const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      editor.focus();
      await waitFrames(4);

      const s0 = captureSnapshot("0:empty");

      await userEvent.keyboard(
        Array.from({ length: 12 }, (_, idx) => `Line ${idx + 1} with steady content`).join(
          "{Shift>}{Enter}{/Shift}",
        ),
      );
      await waitFrames(6);
      const sGrown = captureSnapshot("1:12-lines");

      expect(sGrown.surfaceHeight).toBeGreaterThan(s0.surfaceHeight);
      expect(sGrown.editorLeft).toBe(s0.editorLeft);
      expect(sGrown.editorWidth).toBe(s0.editorWidth);
      expect(sGrown.leadingLeft).toBe(s0.leadingLeft);
      expect(sGrown.leadingTop).toBe(s0.leadingTop);
      expect(sGrown.rightLeft).toBe(s0.rightLeft);
      expect(sGrown.rightTop).toBe(s0.rightTop);
      expect(sGrown.rightWidth).toBe(s0.rightWidth);
      expect(sGrown.statusTop).toBe(s0.statusTop);
      expect(sGrown.transcriptGapFromEnd).toBeLessThanOrEqual(1);

      await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
      await waitFrames(6);
      const sCleared = captureSnapshot("2:cleared");
      expectZeroGeometryDelta(s0, sCleared);
    });

    it(`keeps 0.000 CLS and 0px horizontal control shift in plan follow-up mode at ${width}px`, async () => {
      await render(<ComposerHarness width={width} showPlanFollowUp />);
      await waitFrames(6);

      const obs = installLayoutShiftObserver();
      const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      editor.focus();
      await waitFrames(4);

      const s0 = captureSnapshot("plan:empty");
      await userEvent.keyboard("a");
      await waitFrames(4);
      const s1 = captureSnapshot("plan:1char");
      expectZeroGeometryDelta(s0, s1);

      await userEvent.keyboard("{Backspace}");
      await waitFrames(4);
      const s2 = captureSnapshot("plan:empty-again");
      expectZeroGeometryDelta(s0, s2);

      const shifts = obs.read();
      obs.disconnect();
      expect(shifts.cls).toBe(0);
      expect(shifts.rawShift).toBe(0);
    });
  }

  it("keeps 0.000 CLS when swapping Stop/Send (sendsWhileRunning + connecting) and Resume/Send", async () => {
    for (const props of [
      { phase: "running" as const, sendsWhileRunning: true, connecting: true },
      { phase: "ready" as const, withResume: true },
    ]) {
      await cleanup();
      await render(<ComposerHarness width={1280} {...props} />);
      await waitFrames(6);
      const obs = installLayoutShiftObserver();
      const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
      editor.focus();
      await waitFrames(4);
      const s0 = captureSnapshot("swap:empty");
      await userEvent.keyboard("a");
      await waitFrames(4);
      const s1 = captureSnapshot("swap:1char");
      expectZeroGeometryDelta(s0, s1);
      await userEvent.keyboard("{Backspace}");
      await waitFrames(4);
      const s2 = captureSnapshot("swap:empty-again");
      expectZeroGeometryDelta(s0, s2);
      const shifts = obs.read();
      obs.disconnect();
      expect(shifts.cls).toBe(0);
      expect(shifts.rawShift).toBe(0);
    }
  });

  it("keeps empty-landing hero stationary (0px shift) while typing 1 to 4 lines", async () => {
    await render(<ComposerHarness width={1280} mode="empty-landing" />);
    await waitFrames(6);
    const obs = installLayoutShiftObserver();
    const editor = document.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
    editor.focus();
    await waitFrames(4);

    const s0 = captureSnapshot("landing:empty");
    await userEvent.keyboard("a");
    await waitFrames(4);
    const s1 = captureSnapshot("landing:1char");
    expectZeroGeometryDelta(s0, s1);
    expect(s1.heroTop).toBe(s0.heroTop);

    const shiftsWithin2Lines = obs.read();
    expect(shiftsWithin2Lines.cls).toBe(0);

    await userEvent.keyboard(
      "{Shift>}{Enter}{/Shift}line2{Shift>}{Enter}{/Shift}line3{Shift>}{Enter}{/Shift}line4",
    );
    await waitFrames(4);
    const s2 = captureSnapshot("landing:4lines");
    expect(s2.heroTop).toBe(s0.heroTop);
    expect(s2.leadingTop).toBe(s0.leadingTop);
    expect(s2.rightTop).toBe(s0.rightTop);
    obs.disconnect();
  });
});
