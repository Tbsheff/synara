import { TurnId } from "@synara/contracts";
import { describe, expect, it } from "vitest";
import {
  areWarmTimelinePropsEquivalent,
  MAX_WARM_TIMELINES,
  retainWarmTimelineSlot,
  type WarmMessagesTimelineProps,
  type WarmTimelinePoolState,
} from "./WarmMessagesTimelinePool";

function makeTimelineProps(
  overrides: Partial<WarmMessagesTimelineProps> = {},
): WarmMessagesTimelineProps {
  return {
    timelineEntries: [],
    completionDividerBeforeEntryId: null,
    completionSummary: null,
    turnDiffSummaryByAssistantMessageId: new Map(),
    nowIso: "2026-12-15T22:00:00.000Z",
    expandedWorkGroups: {},
    onToggleWorkGroup: () => {},
    onOpenTurnDiff: () => {},
    revertTurnCountByUserMessageId: new Map(),
    onRevertUserMessage: () => {},
    isRevertingCheckpoint: false,
    onImageExpand: () => {},
    markdownCwd: "/workspace/repo",
    resolvedTheme: "dark",
    workspaceRoot: "/workspace/repo",
    isWorking: false,
    activeTurnInProgress: false,
    activeTurnStartedAt: null,
    activeTurnDurationMs: null,
    turnTimingByTurnId: new Map(),
    activeTurnId: null,
    workLogTone: "neutral",
    scrollContainer: null,
    ...overrides,
  } as WarmMessagesTimelineProps;
}

describe("WarmMessagesTimelinePool", () => {
  it("preserves stable DOM insertion order on warm hits and evicts least-recently-used slot", () => {
    let state: WarmTimelinePoolState = { retainedIds: [], lruOrder: [] };
    for (let i = 1; i <= MAX_WARM_TIMELINES; i += 1) {
      state = retainWarmTimelineSlot(state, `t-${i}`);
    }
    const initialIds = Array.from({ length: MAX_WARM_TIMELINES }, (_, index) => `t-${index + 1}`);
    expect(state.retainedIds).toEqual(initialIds);

    const beforeRevisit = state.retainedIds;
    state = retainWarmTimelineSlot(state, "t-1");
    expect(state.retainedIds).toBe(beforeRevisit);
    expect(state.lruOrder).toEqual([...initialIds.slice(1), "t-1"]);

    const nextId = `t-${MAX_WARM_TIMELINES + 1}`;
    state = retainWarmTimelineSlot(state, nextId);
    expect(state.retainedIds).toEqual(["t-1", ...initialIds.slice(2), nextId]);
    expect(state.lruOrder).toEqual([...initialIds.slice(2), "t-1", nextId]);
  });

  it("treats freshly allocated equivalent maps/objects as equal so warm reactivations skip re-render", () => {
    const turnId = TurnId.makeUnsafe("turn-1");
    const prev = makeTimelineProps({
      expandedWorkGroups: { "group-1": true },
      turnTimingByTurnId: new Map([
        [
          turnId,
          {
            startedAt: "2026-12-15T22:00:00.000Z",
            completedAt: "2026-12-15T22:00:05.000Z",
            interrupted: false,
          },
        ],
      ]),
      nowIso: "2026-12-15T22:00:01.000Z",
    });
    const next = makeTimelineProps({
      expandedWorkGroups: { "group-1": true },
      turnTimingByTurnId: new Map([
        [
          turnId,
          {
            startedAt: "2026-12-15T22:00:00.000Z",
            completedAt: "2026-12-15T22:00:05.000Z",
            interrupted: false,
          },
        ],
      ]),
      nowIso: "2026-12-15T22:05:00.000Z",
    });

    expect(areWarmTimelinePropsEquivalent(prev, next)).toBe(true);
  });

  it("detects real prop changes on reactivation", () => {
    const base = makeTimelineProps({ expandedWorkGroups: { "group-1": false } });
    expect(
      areWarmTimelinePropsEquivalent(
        base,
        makeTimelineProps({ expandedWorkGroups: { "group-1": true } }),
      ),
    ).toBe(false);
    expect(areWarmTimelinePropsEquivalent(base, makeTimelineProps({ isWorking: true }))).toBe(
      false,
    );
    expect(
      areWarmTimelinePropsEquivalent(
        makeTimelineProps({ isWorking: true, nowIso: "2026-12-15T22:00:01.000Z" }),
        makeTimelineProps({ isWorking: true, nowIso: "2026-12-15T22:00:02.000Z" }),
      ),
    ).toBe(false);
  });
});
