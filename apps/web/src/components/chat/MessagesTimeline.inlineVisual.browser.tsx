import "../../index.css";

import type { LegendListRef } from "@legendapp/list/react";
import { MessageId, type NativeApi, ThreadId, TurnId } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRef } from "react";
import { userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import type { TimelineEntry } from "../../session-logic";
import { clearInlineVisualReaderStateForTests } from "./inlineVisualBlocks.logic";
import { MessagesTimeline } from "./MessagesTimeline";
import { useChatTranscriptScroll } from "./useChatTranscriptScroll";

vi.mock("~/env", () => ({ isElectron: true }));

const THREAD_ID = ThreadId.makeUnsafe("thread-visual-follow");
const NOW = "2026-10-12T12:00:00.000Z";
const VISUAL = {
  visualId: `vis_${"9".repeat(32)}`,
  title: "Growing chart",
  height: 120,
  byteLength: 300,
  sha256: "e".repeat(64),
};
const GROWING_PAGE = `<div id="box" style="height:200px;background:var(--series-1)">chart body</div><script>
  addEventListener("message", (event) => {
    if (event.data && typeof event.data.grow === "number") box.style.height = event.data.grow + "px";
    // A reader's wheel over the page, as the page's own document sees it.
    if (event.data && event.data.wheel) dispatchEvent(new WheelEvent("wheel", { deltaY: event.data.wheel }));
  });
  addEventListener("load", () => parent.postMessage({ probe: "visual-ready" }, "*"));
</script>`;

const baseEntries: TimelineEntry[] = [
  {
    id: "entry-reply",
    kind: "message",
    createdAt: NOW,
    message: {
      id: MessageId.makeUnsafe("reply"),
      role: "assistant",
      text: "Measured every package.\n\n".repeat(40),
      createdAt: NOW,
      streaming: false,
    },
  },
  {
    id: "entry-visual",
    kind: "work",
    createdAt: "2026-10-12T12:00:01.000Z",
    entry: {
      id: "visual",
      createdAt: "2026-10-12T12:00:01.000Z",
      label: "Visual: Growing chart",
      tone: "info",
      activityKind: "visual.shown",
      inlineVisual: VISUAL,
    },
  },
];
interface TurnState {
  readonly timelineEntries: TimelineEntry[];
  readonly activeTurnId?: TurnId;
  readonly activeTurnStartedAt?: string;
}

function Transcript({ turn = { timelineEntries: baseEntries } }: { turn?: TurnState }) {
  const listRef = useRef<LegendListRef | null>(null);
  const working = turn.activeTurnId !== undefined;
  const scroll = useChatTranscriptScroll({
    activeThreadId: THREAD_ID,
    legendListRef: listRef,
    timelineEntries: turn.timelineEntries,
    hasStreamingAssistantText: working,
    composerTranscriptInsetPx: 0,
    isInactiveSplitPane: false,
  });
  return (
    <div
      style={{ width: 640, height: 420 }}
      data-follow={scroll.isUserScrollDetached ? "detached" : "following"}
    >
      <MessagesTimeline
        hasMessages
        isWorking={working}
        activeTurnInProgress={working}
        activeTurnStartedAt={turn.activeTurnStartedAt ?? null}
        {...(turn.activeTurnId ? { activeTurnId: turn.activeTurnId } : {})}
        listRef={listRef}
        threadId={THREAD_ID}
        followLiveOutput={!scroll.isUserScrollDetached}
        onIsAtEndChange={scroll.onIsAtEndChange}
        onMessagesScroll={scroll.onMessagesScrollBase}
        onMessagesWheel={scroll.onMessagesWheelBase}
        onMessagesPointerDown={scroll.onMessagesPointerDownBase}
        onMessagesPointerUp={scroll.onMessagesPointerUpBase}
        onEmbeddedScrollIntent={scroll.onEmbeddedScrollIntent}
        timelineEntries={turn.timelineEntries}
        turnDiffSummaryByAssistantMessageId={new Map()}
        nowIso={NOW}
        onOpenTurnDiff={() => {}}
        revertTurnCountByUserMessageId={new Map()}
        onRevertUserMessage={() => {}}
        isRevertingCheckpoint={false}
        onImageExpand={() => {}}
        markdownCwd={undefined}
        resolvedTheme="light"
        timestampFormat="locale"
        workspaceRoot={undefined}
      />
    </div>
  );
}

let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => {
  await cleanup?.();
  cleanup = null;
  clearInlineVisualReaderStateForTests();
  vi.unstubAllGlobals();
});

async function mountTranscript() {
  vi.stubGlobal("nativeApi", {
    orchestration: {
      getInlineVisual: vi.fn(async () => ({ visualId: VISUAL.visualId, html: GROWING_PAGE })),
    },
  } as unknown as NativeApi);
  let ready = false;
  const onReady = (event: MessageEvent) => {
    if (event.data?.probe === "visual-ready") ready = true;
  };
  window.addEventListener("message", onReady);
  const client = new QueryClient();
  const screen = await render(
    <QueryClientProvider client={client}>
      <Transcript />
    </QueryClientProvider>,
  );
  cleanup = async () => {
    window.removeEventListener("message", onReady);
    await screen.unmount();
    client.clear();
  };
  await expect.poll(() => ready).toBe(true);
  const list = document.querySelector<HTMLElement>("[data-chat-scroll-container]")!;
  const frame = document.querySelector<HTMLIFrameElement>("iframe[data-inline-visual-frame]")!;
  await expect.poll(() => frame.getBoundingClientRect().height).toBe(200);
  const distanceFromEnd = () => list.scrollHeight - list.clientHeight - list.scrollTop;
  const grow = async (height: number) => {
    frame.contentWindow!.postMessage({ grow: height }, "*");
    await expect.poll(() => frame.getBoundingClientRect().height).toBe(height);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50))),
    );
  };
  return { list, frame, distanceFromEnd, grow, followState };
}

const followState = () =>
  document.querySelector("[data-follow]")?.getAttribute("data-follow") ?? null;

it("keeps a reader at the end while a visual grows", async () => {
  const { distanceFromEnd, grow } = await mountTranscript();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);

  await grow(900);

  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
});

it("leaves a reader who scrolled up in place while a visual grows", async () => {
  const { list, distanceFromEnd, grow } = await mountTranscript();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);

  // Not so far that the visual leaves the viewport: Chromium throttles
  // rendering in off-screen cross-origin frames, so they report no growth.
  await userEvent.wheel(list, { delta: { y: -120 } });
  await expect.poll(distanceFromEnd).toBeGreaterThan(60);
  const readingTop = list.scrollTop;
  const readingDistance = distanceFromEnd();

  await grow(900);

  expect(list.scrollTop).toBeCloseTo(readingTop, 0);
  expect(distanceFromEnd()).toBeCloseTo(readingDistance + 700, 0);
});

it("releases follow when the reader scrolls up over a visual", async () => {
  const { list, frame, distanceFromEnd, grow, followState } = await mountTranscript();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
  expect(followState()).toBe("following");

  await userEvent.wheel(frame, { delta: { y: -120 } });
  await expect.poll(distanceFromEnd).toBeGreaterThan(60);
  await expect.poll(followState).toBe("detached");
  const readingTop = list.scrollTop;

  await grow(900);

  expect(list.scrollTop).toBeCloseTo(readingTop, 0);
  expect(followState()).toBe("detached");
});

const TURN_ID = TurnId.makeUnsafe("turn-visual");
const at = (second: number) => `2026-10-12T12:01:0${second}.000Z`;
const TURN_VISUAL = { ...VISUAL, visualId: `vis_${"7".repeat(32)}`, title: "Budget" };
const TURN_PAGE = `<p style="height:160px">budget tool</p><script>
  let value = 0;
  addEventListener("message", (event) => {
    if (event.data && typeof event.data.set === "number") value = event.data.set;
    if (event.data && event.data.ask) parent.postMessage({ probe: "value", value }, "*");
  });
  parent.postMessage({ probe: "visual-ready" }, "*");
</script>`;

const ANSWER_LEAD = "Two dependencies are over budget.";
const ANSWER_TAIL = "Trim them first.";

function turnEntries(settled: boolean, placed = true): TimelineEntry[] {
  return [
    {
      id: "entry-request",
      kind: "message",
      createdAt: at(0),
      message: {
        id: MessageId.makeUnsafe("request"),
        role: "user",
        text: "Check the bundle budget.",
        createdAt: at(0),
        streaming: false,
        turnId: TURN_ID,
      },
    },
    {
      id: "entry-tool",
      kind: "work",
      createdAt: at(1),
      entry: {
        id: "tool",
        createdAt: at(1),
        label: "Read bundle stats",
        tone: "tool",
        turnId: TURN_ID,
      },
    },
    {
      id: "entry-turn-visual",
      kind: "work",
      createdAt: at(2),
      entry: {
        id: "turn-visual",
        createdAt: at(2),
        label: "Visual: Budget",
        tone: "info",
        activityKind: "visual.shown",
        turnId: TURN_ID,
        inlineVisual: TURN_VISUAL,
      },
    },
    {
      id: "entry-answer",
      kind: "message",
      createdAt: at(3),
      message: {
        id: MessageId.makeUnsafe("answer"),
        role: "assistant",
        text: placed
          ? `${ANSWER_LEAD}\n\n\`\`\`synara-visual\n${TURN_VISUAL.visualId}\n\`\`\`\n\n${ANSWER_TAIL}`
          : ANSWER_LEAD,
        createdAt: at(3),
        streaming: !settled,
        turnId: TURN_ID,
        ...(settled ? { completedAt: at(4) } : {}),
      },
    },
  ];
}

async function mountLiveTurn(earlier: TimelineEntry[] = []) {
  vi.stubGlobal("nativeApi", {
    orchestration: {
      getInlineVisual: vi.fn(async () => ({ visualId: TURN_VISUAL.visualId, html: TURN_PAGE })),
    },
  } as unknown as NativeApi);
  const probes: Array<Record<string, unknown>> = [];
  const onProbe = (event: MessageEvent) => {
    if (event.data?.probe) probes.push(event.data as Record<string, unknown>);
  };
  window.addEventListener("message", onProbe);
  const client = new QueryClient();
  const view = (turn: TurnState) => (
    <QueryClientProvider client={client}>
      <Transcript turn={turn} />
    </QueryClientProvider>
  );
  const screen = await render(
    view({
      timelineEntries: [...earlier, ...turnEntries(false)],
      activeTurnId: TURN_ID,
      activeTurnStartedAt: at(0),
    }),
  );
  cleanup = async () => {
    window.removeEventListener("message", onProbe);
    await screen.unmount();
    client.clear();
  };
  await expect.poll(() => probes.some((entry) => entry.probe === "visual-ready")).toBe(true);
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[title="${TURN_VISUAL.title}"]`)!;
  const list = document.querySelector<HTMLElement>("[data-chat-scroll-container]")!;
  const settle = async () => {
    await screen.rerender(view({ timelineEntries: [...earlier, ...turnEntries(true)] }));
    await vi.waitUntil(() =>
      [...document.querySelectorAll("button, span")].some((element) =>
        element.textContent?.trim().startsWith("Worked for"),
      ),
    );
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50))),
    );
  };
  return { frame, list, probes, settle };
}

const paragraph = (text: string) =>
  [...document.querySelectorAll("p")].find((element) => element.textContent === text)!;

it("keeps a placed visual's page inside the answer when the turn settles", async () => {
  const { frame, probes, settle } = await mountLiveTurn();
  frame.contentWindow!.postMessage({ set: 7 }, "*");

  await settle();
  const header = [...document.querySelectorAll("button, span")].find((element) =>
    element.textContent?.trim().startsWith("Worked for"),
  )!;

  expect(document.querySelector("iframe[data-inline-visual-frame]")).toBe(frame);
  frame.contentWindow!.postMessage({ ask: true }, "*");
  await expect.poll(() => probes.find((entry) => entry.probe === "value")?.value).toBe(7);
  expect(probes.filter((entry) => entry.probe === "visual-ready")).toHaveLength(1);
  expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    paragraph(ANSWER_LEAD).getBoundingClientRect().top,
  );
  expect(paragraph(ANSWER_LEAD).getBoundingClientRect().bottom).toBeLessThanOrEqual(
    frame.getBoundingClientRect().top,
  );
  expect(frame.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    paragraph(ANSWER_TAIL).getBoundingClientRect().top,
  );
  expect(frame.closest("[data-timeline-row-kind]")?.getAttribute("data-timeline-row-kind")).toBe(
    "message",
  );
  expect(document.querySelector('[data-timeline-row-kind="inline-visual"]')).toBeNull();
});

it("shows a visual the answer never placed only once the turn settles, under its header", async () => {
  vi.stubGlobal("nativeApi", {
    orchestration: {
      getInlineVisual: vi.fn(async () => ({ visualId: TURN_VISUAL.visualId, html: TURN_PAGE })),
    },
  } as unknown as NativeApi);
  const client = new QueryClient();
  const view = (turn: TurnState) => (
    <QueryClientProvider client={client}>
      <Transcript turn={turn} />
    </QueryClientProvider>
  );
  const screen = await render(
    view({
      timelineEntries: turnEntries(false, false),
      activeTurnId: TURN_ID,
      activeTurnStartedAt: at(0),
    }),
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };
  await vi.waitUntil(() => document.body.textContent?.includes(ANSWER_LEAD));
  expect(document.querySelector("iframe[data-inline-visual-frame]")).toBeNull();

  await screen.rerender(view({ timelineEntries: turnEntries(true, false) }));

  const frame = await vi.waitUntil(() =>
    document.querySelector<HTMLIFrameElement>("iframe[data-inline-visual-frame]"),
  );
  const answer = [...document.querySelectorAll("p")].find(
    (element) => element.textContent === ANSWER_LEAD,
  )!;
  expect(frame.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    answer.getBoundingClientRect().top,
  );
});

it("leaves follow as the reader set it when a turn with a visual settles", async () => {
  const { list, settle } = await mountLiveTurn(baseEntries.slice(0, 1));
  const distanceFromEnd = () => list.scrollHeight - list.clientHeight - list.scrollTop;
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
  expect(followState()).toBe("following");

  await userEvent.wheel(list, { delta: { y: -300 } });
  await expect.poll(followState).toBe("detached");
  const readingTop = list.scrollTop;

  await settle();

  expect(list.scrollTop).toBeCloseTo(readingTop, 0);
  expect(followState()).toBe("detached");
});

it("keeps a reader at the end when a turn with a visual settles", async () => {
  const { list, settle } = await mountLiveTurn(baseEntries.slice(0, 1));
  const distanceFromEnd = () => list.scrollHeight - list.clientHeight - list.scrollTop;
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);

  await settle();

  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(4);
  expect(followState()).toBe("following");
});

async function waitAnimationFrames(count = 6) {
  for (let i = 0; i < count; i += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

it("keeps scrollTop, card height, tab bar, and surrounding messages stable across 4-tab switches", async () => {
  const fourTabVisual = JSON.stringify({
    title: "Timeline tabs",
    subtitle: "Four views with different heights",
    blocks: [
      {
        type: "tabs",
        tabs: [
          { label: "Overview", blocks: [{ type: "markdown", text: "One short summary line." }] },
          {
            label: "Breakdown",
            blocks: [
              {
                type: "table",
                columns: [
                  { label: "Package" },
                  { label: "KB", format: "number" },
                  { label: "Notes" },
                ],
                rows: [
                  ["shared", 402, "Core utilities and schemas shared across surfaces"],
                  ["web", 1840, "React app with chat timeline, canvas, and inline visuals"],
                  ["server", 1120, "SQLite store, RPC bridge, and provider adapters"],
                  ["desktop", 980, "Electron shell, auto-updater, and native menus"],
                  ["contracts", 215, "Effect schemas for cross-process RPC contracts"],
                  ["cli", 310, "Command line runner and local daemon tooling"],
                ],
              },
            ],
          },
          {
            label: "Metrics",
            blocks: [
              {
                type: "stats",
                items: [
                  { label: "Cold start", value: "380 ms", detail: "-42% vs baseline", lead: true },
                  { label: "CLS", value: "0.000" },
                  { label: "Frame p95", value: "6.4 ms" },
                ],
              },
              {
                type: "bar-chart",
                unit: "ms",
                better: "lower",
                items: [
                  { label: "Initial mount", value: 14, baseline: 28 },
                  { label: "Tab switch", value: 2, baseline: 19 },
                ],
              },
            ],
          },
          {
            label: "Checklist",
            blocks: [
              {
                type: "callout",
                tone: "info",
                title: "Stability goal",
                text: "Switching tabs should never shift card height or timeline scroll position.",
              },
              {
                type: "list",
                style: "steps",
                items: [
                  { title: "Measure baseline", detail: "Record height and CLS.", status: "done" },
                  {
                    title: "Stabilize panels",
                    detail: "Use a shared grid stack.",
                    status: "current",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const entries: TimelineEntry[] = [
    {
      id: "tabs-user-1",
      kind: "message",
      createdAt: "2026-10-12T12:00:00.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-u1"),
        role: "user",
        text: "Show earlier summary.",
        createdAt: "2026-10-12T12:00:00.000Z",
        streaming: false,
      },
    },
    {
      id: "tabs-assistant-1",
      kind: "message",
      createdAt: "2026-10-12T12:00:01.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-a1"),
        role: "assistant",
        text: "Earlier context line.\n\n".repeat(16),
        createdAt: "2026-10-12T12:00:01.000Z",
        streaming: false,
      },
    },
    {
      id: "tabs-user-2",
      kind: "message",
      createdAt: "2026-10-12T12:00:04.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-u2"),
        role: "user",
        text: "Show the 4-tab visual.",
        createdAt: "2026-10-12T12:00:04.000Z",
        streaming: false,
      },
    },
    {
      id: "tabs-assistant-2",
      kind: "message",
      createdAt: "2026-10-12T12:00:05.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-a2"),
        role: "assistant",
        text: `Here is the breakdown:\n\n\`\`\`synara-ui\n${fourTabVisual}\n\`\`\`\n\nSummary text right after the visual.`,
        createdAt: "2026-10-12T12:00:05.000Z",
        streaming: false,
      },
    },
    {
      id: "tabs-user-3",
      kind: "message",
      createdAt: "2026-10-12T12:00:09.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-u3"),
        role: "user",
        text: "Follow-up prompt.",
        createdAt: "2026-10-12T12:00:09.000Z",
        streaming: false,
      },
    },
    {
      id: "tabs-assistant-3",
      kind: "message",
      createdAt: "2026-10-12T12:00:10.000Z",
      message: {
        id: MessageId.makeUnsafe("tabs-a3"),
        role: "assistant",
        text: "Follow-up message below the tabs visual.",
        createdAt: "2026-10-12T12:00:10.000Z",
        streaming: false,
      },
    },
  ];

  const client = new QueryClient();
  const screen = await render(
    <QueryClientProvider client={client}>
      <Transcript turn={{ timelineEntries: entries }} />
    </QueryClientProvider>,
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };

  await expect.element(screen.getByRole("tab", { name: "Overview" })).toBeVisible();
  await waitAnimationFrames(8);

  const list = document.querySelector<HTMLElement>("[data-chat-scroll-container]")!;
  const labels = ["Overview", "Breakdown", "Metrics", "Checklist"] as const;

  const assertStablePass = async () => {
    await waitAnimationFrames(6);
    const card = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
    const tabBar = screen.getByRole("tablist", { name: "Views" }).element();
    const afterText = screen.getByText("Follow-up message below the tabs visual.").element();
    const initialCardHeight = card.getBoundingClientRect().height;
    const initialTabBarTop = tabBar.getBoundingClientRect().top;
    const initialAfterTop = afterText.getBoundingClientRect().top;
    const initialScrollTop = list.scrollTop;

    const shifts: Array<PerformanceEntry & { value: number }> = [];
    const observer = new PerformanceObserver((entryList) => {
      for (const entry of entryList.getEntries()) {
        shifts.push(entry as PerformanceEntry & { value: number });
      }
    });
    observer.observe({ type: "layout-shift", buffered: false });

    try {
      for (const label of [...labels.slice(1), labels[0]]) {
        (screen.getByRole("tab", { name: label }).element() as HTMLButtonElement).click();
        await waitAnimationFrames(6);
        expect(card.getBoundingClientRect().height).toBeCloseTo(initialCardHeight, 2);
        expect(tabBar.getBoundingClientRect().top).toBeCloseTo(initialTabBarTop, 2);
        expect(afterText.getBoundingClientRect().top).toBeCloseTo(initialAfterTop, 2);
        expect(list.scrollTop).toBeCloseTo(initialScrollTop, 2);
      }
      expect(shifts.reduce((sum, entry) => sum + entry.value, 0)).toBe(0);
    } finally {
      observer.disconnect();
    }
  };

  await assertStablePass();

  await userEvent.wheel(list, { delta: { y: -120 } });
  await expect.poll(followState).toBe("detached");
  await assertStablePass();
});

it("keeps calculator, checklist, and tab edits while a synara-ui fence streams, appends blocks, settles, and remounts", async () => {
  const STREAM_TURN_ID = TurnId.makeUnsafe("turn-streaming-controls");
  const STREAM_MSG_ID = MessageId.makeUnsafe("answer-streaming-controls");
  const calculatorBlock = {
    type: "calculator",
    title: "Release sizing",
    inputs: [
      { id: "workers", label: "Workers", value: 2 },
      { id: "rate", label: "Rate", value: 10, min: 0, max: 100, step: 1 },
    ],
    outputs: [{ label: "Throughput", formula: "workers * rate" }],
  };
  const checklistBlock = {
    type: "list",
    title: "Phase 1 checks",
    style: "checklist",
    items: [{ title: "Keep slider state" }, { title: "Verify settle" }],
  };
  const tabsBlock = {
    type: "tabs",
    tabs: [
      { label: "Overview", blocks: [{ type: "markdown", text: "Overview tab body." }] },
      { label: "Details", blocks: [{ type: "markdown", text: "Details tab body." }] },
    ],
  };
  const appendedBlock = {
    type: "callout",
    tone: "info",
    title: "Late update",
    text: "Appended while still streaming.",
  };

  const makeStreamEntries = (text: string, streaming: boolean): TimelineEntry[] => [
    {
      id: "entry-stream-user",
      kind: "message",
      createdAt: at(0),
      message: {
        id: MessageId.makeUnsafe("request-streaming-controls"),
        role: "user",
        text: "Build an interactive rollout calculator.",
        createdAt: at(0),
        streaming: false,
        turnId: STREAM_TURN_ID,
      },
    },
    {
      id: "entry-stream-assistant",
      kind: "message",
      createdAt: at(1),
      message: {
        id: STREAM_MSG_ID,
        role: "assistant",
        text,
        createdAt: at(1),
        streaming,
        turnId: STREAM_TURN_ID,
        ...(streaming ? {} : { completedAt: at(5) }),
      },
    },
  ];

  const streamingInitialText =
    `Here is the live plan:\n\n\`\`\`synara-ui\n` +
    `{"title":"Phase 1 Live Plan","blocks":[` +
    `${JSON.stringify(calculatorBlock)},` +
    `${JSON.stringify(checklistBlock)},` +
    `${JSON.stringify(tabsBlock)},` +
    `{"type":"callout","tone":"info","text":"Still strea`;

  const streamingAppendedText =
    `Here is the live plan:\n\n\`\`\`synara-ui\n` +
    `{"title":"Phase 1 Live Plan","blocks":[` +
    `${JSON.stringify(calculatorBlock)},` +
    `${JSON.stringify(checklistBlock)},` +
    `${JSON.stringify(tabsBlock)},` +
    `${JSON.stringify(appendedBlock)},` +
    `{"type":"markdown","text":"More text strea`;

  const settledText =
    `Here is the live plan:\n\n\`\`\`synara-ui\n` +
    `${JSON.stringify({
      title: "Phase 1 Live Plan",
      blocks: [calculatorBlock, checklistBlock, tabsBlock, appendedBlock],
    })}\n\`\`\`\n\nAll blocks have settled.`;

  const client = new QueryClient();
  const view = (turn: TurnState) => (
    <QueryClientProvider client={client}>
      <Transcript turn={turn} />
    </QueryClientProvider>
  );
  const screen = await render(
    view({
      timelineEntries: makeStreamEntries(streamingInitialText, true),
      activeTurnId: STREAM_TURN_ID,
      activeTurnStartedAt: at(0),
    }),
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };

  const workersInput = screen.getByLabelText("Workers");
  await expect.element(workersInput).toBeVisible();
  await expect.element(screen.getByText("20", { exact: true })).toBeVisible();

  await userEvent.clear(workersInput);
  await userEvent.type(workersInput, "5");
  await expect.element(screen.getByText("50", { exact: true })).toBeVisible();

  const slider = screen.getByRole("slider", { name: "Rate" }).element() as HTMLInputElement;
  slider.focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect.poll(() => Number(slider.value)).toBe(12);
  await expect.element(screen.getByText("60", { exact: true })).toBeVisible();

  const checkbox = screen.getByRole("checkbox").first();
  await userEvent.click(checkbox);
  await expect.element(checkbox).toBeChecked();

  const detailsTab = screen.getByRole("tab", { name: "Details" });
  await userEvent.click(detailsTab);
  await expect.element(detailsTab).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByText("Details tab body.")).toBeVisible();

  await screen.rerender(
    view({
      timelineEntries: makeStreamEntries(streamingAppendedText, true),
      activeTurnId: STREAM_TURN_ID,
      activeTurnStartedAt: at(0),
    }),
  );

  await expect.element(screen.getByText("Appended while still streaming.")).toBeVisible();
  expect((screen.getByLabelText("Workers").element() as HTMLInputElement).value).toBe("5");
  expect((screen.getByRole("slider", { name: "Rate" }).element() as HTMLInputElement).value).toBe(
    "12",
  );
  await expect.element(screen.getByText("60", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("checkbox").first()).toBeChecked();
  await expect
    .element(screen.getByRole("tab", { name: "Details" }))
    .toHaveAttribute("aria-selected", "true");

  await screen.rerender(
    view({
      timelineEntries: makeStreamEntries(settledText, false),
    }),
  );

  await expect.element(screen.getByText("All blocks have settled.")).toBeVisible();
  expect((screen.getByLabelText("Workers").element() as HTMLInputElement).value).toBe("5");
  expect((screen.getByRole("slider", { name: "Rate" }).element() as HTMLInputElement).value).toBe(
    "12",
  );
  await expect.element(screen.getByText("60", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("checkbox").first()).toBeChecked();
  await expect
    .element(screen.getByRole("tab", { name: "Details" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByText("Details tab body.")).toBeVisible();

  await screen.rerender(view({ timelineEntries: baseEntries }));
  await expect.element(screen.getByText("All blocks have settled.")).not.toBeInTheDocument();

  await screen.rerender(
    view({
      timelineEntries: makeStreamEntries(settledText, false),
    }),
  );

  await expect.element(screen.getByText("All blocks have settled.")).toBeVisible();
  expect((screen.getByLabelText("Workers").element() as HTMLInputElement).value).toBe("5");
  expect((screen.getByRole("slider", { name: "Rate" }).element() as HTMLInputElement).value).toBe(
    "12",
  );
  await expect.element(screen.getByText("60", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("checkbox").first()).toBeChecked();
  await expect
    .element(screen.getByRole("tab", { name: "Details" }))
    .toHaveAttribute("aria-selected", "true");
});

const recipeSource = `<Number bind="n" label="Bagels" value={7} min={1} />
<Row label="Bread flour">{75*n} g</Row>
<Row label="Water">{45*n} g</Row>
<Row label="Salt">{2*n} g</Row>`;
const splitSource = `${recipeSource}
<Toggle bind="split" label="Split into two batches" value={false} />
**Per batch**
<Row label="Bread flour">{75*n/(split ? 2 : 1)} g</Row>
<Row label="Water">{45*n/(split ? 2 : 1)} g</Row>
<Row label="Salt">{2*n/(split ? 2 : 1)} g</Row>`;

it("keeps local edits while markup streams, settles, resizes and receives a follow-up", async () => {
  const client = new QueryClient();
  const answer = (source: string, streaming: boolean, id = "recipe"): TimelineEntry => ({
    id,
    kind: "message",
    createdAt: at(id === "split" ? 3 : 1),
    message: {
      id: MessageId.makeUnsafe(id),
      role: "assistant",
      turnId: TurnId.makeUnsafe(id),
      createdAt: at(id === "split" ? 3 : 1),
      streaming,
      text: "Scale each ingredient.\n\n```synara-ui\n" + source + (streaming ? "" : "\n```"),
    },
  });
  const view = (...timelineEntries: TimelineEntry[]) => (
    <QueryClientProvider client={client}>
      <Transcript turn={{ timelineEntries }} />
    </QueryClientProvider>
  );
  const screen = await render(
    view(answer(recipeSource.slice(0, recipeSource.indexOf("Water")), true)),
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };
  const input = screen.getByLabelText("Bagels", { exact: true });
  await expect.element(input).toBeVisible();
  const top = input.element().getBoundingClientRect().top;
  (input.element() as HTMLInputElement).select();
  await userEvent.keyboard("{Backspace}8");
  await expect.element(screen.getByText("600 g")).toBeVisible();
  expect(input.element().getBoundingClientRect().top).toBeCloseTo(top, 0);
  await screen.rerender(view(answer(recipeSource, true)));
  await expect.element(screen.getByText("360 g")).toBeVisible();
  expect(input.element()).toBe(document.activeElement);
  await screen.rerender(view(answer(recipeSource, false)));
  await expect.element(screen.getByText("16 g")).toBeVisible();
  const parent = document.querySelector<HTMLElement>("[data-follow]")!;
  parent.style.width = "360px";
  await userEvent.click(screen.getByRole("button", { name: "Decrease Bagels" }));
  await expect.element(screen.getByText("525 g")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Increase Bagels" }));
  await expect.element(screen.getByText("600 g")).toBeVisible();
  const question: TimelineEntry = {
    id: "question",
    kind: "message",
    createdAt: at(2),
    message: {
      id: MessageId.makeUnsafe("question"),
      role: "user",
      createdAt: at(2),
      streaming: false,
      turnId: TurnId.makeUnsafe("split"),
      text: "Can I split this into two batches?",
    },
  };
  await screen.rerender(
    view(answer(recipeSource, false), question, answer(splitSource, false, "split")),
  );
  await userEvent.click(screen.getByRole("switch", { name: "Split into two batches" }));
  await expect.element(screen.getByText("262.5 g")).toBeVisible();
  await expect.element(screen.getByText("600 g")).toBeVisible();
  expect(parent.scrollWidth).toBeLessThanOrEqual(parent.clientWidth);
  await screen.rerender(view(answer(recipeSource, false)));
  await expect.element(screen.getByText("600 g")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  await expect.element(screen.getByText("525 g")).toBeVisible();
});
