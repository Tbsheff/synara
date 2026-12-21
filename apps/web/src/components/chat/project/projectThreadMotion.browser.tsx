import "~/index.css";

import { ProjectId, ThreadId } from "@synara/contracts";
import { type LegendListRef } from "@legendapp/list/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { paneSwitchLayerClassName } from "~/lib/disclosureMotion";
import type { Pane, PaneId } from "~/splitViewStore";
import { SplitPaneLayout } from "../SplitPaneLayout";
import {
  WarmMessagesTimelinePool,
  type WarmMessagesTimelineProps,
} from "../WarmMessagesTimelinePool";
import { HubRightPaneShell } from "./HubRightPaneShell";

vi.mock("../MessagesTimeline", () => ({
  MessagesTimeline: (props: { threadId: string; nowIso?: string }) => (
    <div
      data-testid={`mock-timeline-${props.threadId}`}
      data-scroll-host={props.threadId}
      style={{ height: 240, overflowY: "auto" }}
    >
      <div style={{ height: 1200 }}>
        Thread {props.threadId} {props.nowIso ?? ""}
      </div>
    </div>
  ),
}));

const HUB_PROJECT_ID = ProjectId.makeUnsafe("project-motion-hub");
const THREAD_A = ThreadId.makeUnsafe("thread-motion-a");
const THREAD_B = ThreadId.makeUnsafe("thread-motion-b");
const THREAD_C = ThreadId.makeUnsafe("thread-motion-c");

function makeTimelineProps(threadId: string, nowIso = "2026-12-21T10:00:00.000Z") {
  return {
    threadId,
    timelineEntries: [],
    hasMessages: true,
    isWorking: false,
    activeTurnId: null,
    activeTurnInProgress: false,
    activeTurnStartedAt: null,
    worktreeSetup: null,
    isRevertingCheckpoint: false,
    followLiveOutput: true,
    onIsAtEndChange: () => {},
    onTrailHighlightsChange: () => {},
    onMessagesScroll: () => {},
    onMessagesClickCapture: () => {},
    onMessagesMouseUp: () => {},
    onMessagesWheel: () => {},
    onMessagesPointerDown: () => {},
    onMessagesPointerUp: () => {},
    onMessagesPointerCancel: () => {},
    onMessagesTouchStart: () => {},
    onMessagesTouchMove: () => {},
    onMessagesTouchEnd: () => {},
    onOpenTurnDiff: () => {},
    onOpenThread: () => {},
    onRevertUserMessage: () => {},
    onImageExpand: () => {},
    revertTurnCountByUserMessageId: new Map(),
    turnDiffSummaryByAssistantMessageId: new Map(),
    resolvedTheme: "dark",
    chatFontSizePx: 13,
    timestampFormat: "12-hour",
    markdownCwd: "/tmp/repo",
    workspaceRoot: "/tmp/repo",
    nowIso,
  } as unknown as WarmMessagesTimelineProps;
}

async function setReducedMotion(enabled: boolean) {
  const protocol = cdp() as {
    send(
      method: "Emulation.setEmulatedMedia",
      params: { features: { name: string; value: string }[] },
    ): Promise<void>;
  };
  await protocol.send("Emulation.setEmulatedMedia", {
    features: enabled ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [],
  });
}

function nextFrame() {
  return new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
}

afterEach(async () => {
  await setReducedMotion(false);
  window.localStorage.clear();
});

describe("project and thread open/switch animations", () => {
  it("skips initial thread animation, transitions rapidly between threads without scroll/layout jumps, and never replays on re-render", async () => {
    await page.viewport(1000, 600);

    function Harness() {
      const [activeThreadId, setActiveThreadId] = useState<string>(THREAD_A);
      const [tick, setTick] = useState(0);
      const listRef = useRef<LegendListRef | null>(null);
      return (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <button type="button" onClick={() => setActiveThreadId(THREAD_A)}>
              Thread A
            </button>
            <button type="button" onClick={() => setActiveThreadId(THREAD_B)}>
              Thread B
            </button>
            <button type="button" onClick={() => setActiveThreadId(THREAD_C)}>
              Thread C
            </button>
            <button type="button" onClick={() => setTick((n) => n + 1)}>
              Rerender {tick}
            </button>
          </div>
          <div className="relative h-[260px] w-[500px] overflow-hidden">
            <WarmMessagesTimelinePool
              activeThreadId={activeThreadId}
              canRetainActive
              timelineProps={makeTimelineProps(activeThreadId, `tick-${tick}`)}
              listRef={listRef}
            />
          </div>
        </div>
      );
    }

    const screen = await render(<Harness />);
    try {
      const slotA = screen.container.querySelector<HTMLElement>(
        `[data-warm-timeline-slot="${THREAD_A}"]`,
      )!;
      expect(slotA.getAnimations()).toHaveLength(0);
      expect(getComputedStyle(slotA).opacity).toBe("1");

      const scrollerA = screen.container.querySelector<HTMLElement>(
        `[data-scroll-host="${THREAD_A}"]`,
      )!;
      scrollerA.scrollTop = 320;
      const rectBefore = slotA.getBoundingClientRect();

      await page.getByRole("button", { name: "Thread B" }).click();
      await page.getByRole("button", { name: "Thread C" }).click();
      await page.getByRole("button", { name: "Thread A" }).click();

      const slotAAfterSwitch = screen.container.querySelector<HTMLElement>(
        `[data-warm-timeline-slot="${THREAD_A}"]`,
      )!;
      const computedA = getComputedStyle(slotAAfterSwitch);
      expect(computedA.transitionProperty).toBe("opacity");
      expect(computedA.transitionDuration).toBe("0.14s");
      expect(computedA.transitionTimingFunction).toBe("cubic-bezier(0.23, 1, 0.32, 1)");

      await vi.waitFor(() => {
        expect(getComputedStyle(slotAAfterSwitch).opacity).toBe("1");
        expect(slotAAfterSwitch.getAnimations()).toHaveLength(0);
      });

      expect(scrollerA.scrollTop).toBe(320);
      expect(slotAAfterSwitch.getBoundingClientRect().top).toBeCloseTo(rectBefore.top, 0);
      expect(slotAAfterSwitch.getBoundingClientRect().height).toBeCloseTo(rectBefore.height, 0);

      const slotB = screen.container.querySelector<HTMLElement>(
        `[data-warm-timeline-slot="${THREAD_B}"]`,
      )!;
      expect(slotB.getAttribute("aria-hidden")).toBe("true");
      expect(slotB.inert).toBe(true);

      await page.getByRole("button", { name: /^Rerender/ }).click();
      await nextFrame();
      expect(slotAAfterSwitch.getAnimations()).toHaveLength(0);
    } finally {
      await screen.unmount();
    }
  });

  it("uses GPU-composited translate/opacity for Hub right pane and worker switches, and settles immediately with reduced motion", async () => {
    await page.viewport(1000, 600);

    function Harness() {
      const [mode, setMode] = useState<"panel" | "worker">("panel");
      const [fit, setFit] = useState<"side-by-side" | "overlay">("overlay");
      return (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2 p-2">
            <button type="button" onClick={() => setMode("panel")}>
              Show overview
            </button>
            <button type="button" onClick={() => setMode("worker")}>
              Show worker
            </button>
            <button
              type="button"
              onClick={() => setFit((prev) => (prev === "overlay" ? "side-by-side" : "overlay"))}
            >
              Toggle fit
            </button>
          </div>
          <div className="relative flex h-[480px] w-[800px]">
            <HubRightPaneShell
              projectId={HUB_PROJECT_ID}
              ariaLabel="Hub worker"
              fit={fit}
              isFocused
              onFocus={() => {}}
              onClose={() => {}}
            >
              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                <div
                  data-testid="hub-layer-panel"
                  className={`absolute inset-0 ${paneSwitchLayerClassName(mode === "panel", "back", { slideOnMount: false })}`}
                >
                  Overview
                </div>
                <div
                  data-testid="hub-layer-worker"
                  className={`absolute inset-0 ${paneSwitchLayerClassName(mode === "worker", "forward")}`}
                >
                  Worker
                </div>
              </div>
            </HubRightPaneShell>
          </div>
        </div>
      );
    }

    const screen = await render(<Harness />);
    try {
      const aside = screen.container.querySelector<HTMLElement>("[data-hub-worker-pane]")!;
      const asideStyle = getComputedStyle(aside);
      expect(asideStyle.transitionProperty).toContain("translate");
      expect(asideStyle.transitionProperty).toContain("opacity");
      expect(asideStyle.transitionProperty).not.toContain("width");
      expect(asideStyle.transitionDuration).toBe("0.18s");

      await page.getByRole("button", { name: "Show worker" }).click();
      await page.getByRole("button", { name: "Show overview" }).click();
      await page.getByRole("button", { name: "Show worker" }).click();

      const workerLayer = screen.container.querySelector<HTMLElement>(
        '[data-testid="hub-layer-worker"]',
      )!;
      const workerStyle = getComputedStyle(workerLayer);
      expect(workerStyle.transitionProperty).toContain("translate");
      expect(workerStyle.transitionProperty).toContain("opacity");
      expect(workerStyle.transitionDuration).toBe("0.18s");
      expect(workerStyle.transitionTimingFunction).toBe("cubic-bezier(0.23, 1, 0.32, 1)");

      await vi.waitFor(() => {
        expect(getComputedStyle(workerLayer).opacity).toBe("1");
        expect(getComputedStyle(workerLayer).translate).toBe("none");
        expect(workerLayer.getAnimations()).toHaveLength(0);
      });
    } finally {
      await screen.unmount();
    }

    await setReducedMotion(true);
    const reducedScreen = await render(<Harness />);
    try {
      const aside = reducedScreen.container.querySelector<HTMLElement>("[data-hub-worker-pane]")!;
      expect(aside.getAnimations()).toHaveLength(0);
      await page.getByRole("button", { name: "Show worker" }).click();
      const workerLayer = reducedScreen.container.querySelector<HTMLElement>(
        '[data-testid="hub-layer-worker"]',
      )!;
      expect(workerLayer.getAnimations()).toHaveLength(0);
      expect(getComputedStyle(workerLayer).opacity).toBe("1");
      expect(getComputedStyle(workerLayer).translate).toBe("none");
    } finally {
      await reducedScreen.unmount();
    }
  });

  it("animates project disclosures and new split panes cleanly without layout transitions or reduced-motion drift", async () => {
    await page.viewport(1000, 600);

    const leafA: Pane = {
      kind: "leaf",
      id: "leaf-a" as PaneId,
      threadId: THREAD_A,
      panel: {
        panel: null,
        diffTurnId: null,
        diffFilePath: null,
        hasOpenedPanel: false,
        lastOpenPanel: "browser",
      },
    };
    const leafB: Pane = {
      kind: "leaf",
      id: "leaf-b" as PaneId,
      threadId: THREAD_B,
      panel: {
        panel: null,
        diffTurnId: null,
        diffFilePath: null,
        hasOpenedPanel: false,
        lastOpenPanel: "browser",
      },
    };
    const splitPane: Pane = {
      kind: "split",
      id: "split-1" as PaneId,
      direction: "horizontal",
      ratio: 0.5,
      first: leafA,
      second: leafB,
    };

    function Harness() {
      const [expanded, setExpanded] = useState(false);
      const [pane, setPane] = useState<Pane>(leafA);
      return (
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setExpanded((open) => !open)}>
              Toggle project
            </button>
            <button type="button" onClick={() => setPane(splitPane)}>
              Open split
            </button>
          </div>
          <DisclosureRegion open={expanded}>
            <div data-testid="project-threads">Project thread list</div>
          </DisclosureRegion>
          <div className="flex h-[240px] w-[700px]">
            <SplitPaneLayout
              pane={pane}
              onSetRatio={() => {}}
              renderLeaf={({ leaf }) => <div>Leaf {leaf.id}</div>}
            />
          </div>
        </div>
      );
    }

    const screen = await render(<Harness />);
    try {
      const leafANode = screen.container.querySelector<HTMLElement>(
        '[data-split-leaf-id="leaf-a"]',
      )!;
      await vi.waitFor(() => expect(leafANode.getAnimations()).toHaveLength(0));

      const leafStyle = getComputedStyle(leafANode);
      expect(leafStyle.transitionProperty).toBe("opacity");
      expect(leafStyle.transitionProperty).not.toContain("width");
      expect(leafStyle.transitionProperty).not.toContain("left");
      expect(leafStyle.transitionDuration).toBe("0.15s");

      await page.getByRole("button", { name: "Open split" }).click();
      expect(leafANode.getAnimations()).toHaveLength(0);

      const leafBNode = screen.container.querySelector<HTMLElement>(
        '[data-split-leaf-id="leaf-b"]',
      )!;
      await vi.waitFor(() => {
        expect(getComputedStyle(leafBNode).opacity).toBe("1");
        expect(leafBNode.getAnimations()).toHaveLength(0);
      });

      await page.getByRole("button", { name: "Toggle project" }).click();
      await page.getByRole("button", { name: "Toggle project" }).click();
      await page.getByRole("button", { name: "Toggle project" }).click();
      await expect.element(page.getByTestId("project-threads")).toBeVisible();
    } finally {
      await screen.unmount();
    }

    await setReducedMotion(true);
    const reducedScreen = await render(<Harness />);
    try {
      await page.getByRole("button", { name: "Toggle project" }).click();
      const disclosure = reducedScreen.container.querySelector<HTMLElement>(
        '[data-testid="project-threads"]',
      )!;
      expect(disclosure.parentElement?.getAnimations()).toHaveLength(0);
      await page.getByRole("button", { name: "Open split" }).click();
      const leafBNode = reducedScreen.container.querySelector<HTMLElement>(
        '[data-split-leaf-id="leaf-b"]',
      )!;
      expect(leafBNode.getAnimations()).toHaveLength(0);
    } finally {
      await reducedScreen.unmount();
    }
  });
});
