import { MessageId, TurnId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import {
  createTimelineRowHeightEstimator,
  estimateTimelineRowHeight,
  rememberTimelineRowHeight,
} from "./timelineRowHeight.logic";

const CACHE = { namespace: "plain-chat" };

const LAYOUT = { rowWidthPx: 736, chatFontSizePx: 13 };

function messageRow(id: string, role: "user" | "assistant", text: string): MessagesTimelineRow {
  return {
    kind: "message",
    id,
    createdAt: "2026-10-11T12:00:00.000Z",
    message: {
      id: MessageId.makeUnsafe(id),
      role,
      text,
      createdAt: "2026-10-11T12:00:00.000Z",
      streaming: false,
    },
    durationStart: "2026-10-11T12:00:00.000Z",
    showAssistantCopyButton: role === "assistant",
    assistantCopyStreaming: false,
  };
}

const paragraph = "Representative transcript prose that wraps across the chat column. ".repeat(6);

describe("estimateTimelineRowHeight", () => {
  it("grows with wrapped prose, blank lines and code fences", () => {
    const short = estimateTimelineRowHeight(messageRow("a", "assistant", "Done."), LAYOUT);
    const prose = estimateTimelineRowHeight(
      messageRow("b", "assistant", `${paragraph}\n\n${paragraph}`),
      LAYOUT,
    );
    const withCode = estimateTimelineRowHeight(
      messageRow(
        "c",
        "assistant",
        `${paragraph}\n\n${paragraph}\n\n\`\`\`ts\n${"x;\n".repeat(20)}\`\`\``,
      ),
      LAYOUT,
    );
    expect(short).toBeLessThan(prose);
    expect(prose).toBeLessThan(withCode);
    expect(prose).toBeGreaterThan(180);
  });

  it("scales with the chat font size", () => {
    const user = estimateTimelineRowHeight(messageRow("u", "user", paragraph.repeat(3)), LAYOUT);
    const larger = estimateTimelineRowHeight(messageRow("u", "user", paragraph.repeat(3)), {
      ...LAYOUT,
      chatFontSizePx: 18,
    });
    expect(larger).toBeGreaterThan(user);
  });

  it("accounts for markdown tables and synara-ui blocks beyond raw line count", () => {
    const plain = estimateTimelineRowHeight(messageRow("plain", "assistant", "Summary."), LAYOUT);
    const tableMd = [
      "| File | Status |",
      "| --- | --- |",
      "| a.ts | Pass |",
      "| b.ts | Pass |",
      "| c.ts | Pass |",
      "| d.ts | Pass |",
    ].join("\n");
    const tableHeight = estimateTimelineRowHeight(messageRow("tbl", "assistant", tableMd), LAYOUT);
    const synaraUi = [
      "Overview:",
      "```synara-ui",
      '{"title":"Flow","blocks":[{"type":"diagram","direction":"TD","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"},{"id":"c","label":"C"},{"id":"d","label":"D"}],"edges":[]}]}',
      "```",
    ].join("\n");
    const visualHeight = estimateTimelineRowHeight(
      messageRow("vis", "assistant", synaraUi),
      LAYOUT,
    );
    expect(tableHeight).toBeGreaterThan(plain + 160);
    expect(visualHeight).toBeGreaterThan(360);
  });

  it("estimates mermaid fences and inline-visual rows near their rendered height", () => {
    const mermaid = [
      "Diagram:",
      "```mermaid",
      "flowchart TD",
      "  A --> B",
      "  B --> C",
      "  C --> D",
      "```",
    ].join("\n");
    const mermaidHeight = estimateTimelineRowHeight(
      messageRow("mmd", "assistant", mermaid),
      LAYOUT,
    );
    const visualRow: MessagesTimelineRow = {
      kind: "inline-visual",
      id: "visual-row-1",
      createdAt: "2026-10-11T12:00:00.000Z",
      visual: {
        visualId: "vis-1",
        title: "Chart",
        format: "components",
        height: 420,
        byteLength: 128,
        sha256: "0".repeat(64),
      },
    };
    expect(mermaidHeight).toBeGreaterThan(320);
    expect(estimateTimelineRowHeight(visualRow, LAYOUT)).toBeGreaterThanOrEqual(420);
  });

  it("grows estimated height progressively as partial synara-ui table rows and list items stream", () => {
    const oneRow = estimateTimelineRowHeight(
      messageRow(
        "tbl-1",
        "assistant",
        '```synara-ui\n{"title":"Checks","blocks":[{"type":"table","columns":["Suite","Status"],"rows":[["web","Pass"]]',
      ),
      LAYOUT,
    );
    const fiveRows = estimateTimelineRowHeight(
      messageRow(
        "tbl-5",
        "assistant",
        '```synara-ui\n{"title":"Checks","blocks":[{"type":"table","columns":["Suite","Status"],"rows":[["a","Pass"],["b","Pass"],["c","Pass"],["d","Pass"],["e","Pass"]]',
      ),
      LAYOUT,
    );
    expect(fiveRows).toBeGreaterThan(oneRow + 100);
  });
});

describe("createTimelineRowHeightEstimator", () => {
  it("prefers a height measured in an earlier mount for the same layout", () => {
    const row = messageRow("remembered-row", "assistant", paragraph);
    const estimate = createTimelineRowHeightEstimator(() => LAYOUT, CACHE);
    const estimated = estimate(row);

    rememberTimelineRowHeight(row.id, LAYOUT, estimated + 333, { ...CACHE, row });

    expect(createTimelineRowHeightEstimator(() => LAYOUT, CACHE)(row)).toBe(estimated + 333);
    expect(
      createTimelineRowHeightEstimator(() => ({ ...LAYOUT, rowWidthPx: 420 }), CACHE)(row),
    ).not.toBe(estimated + 333);
  });

  it("re-estimates when the layout changes", () => {
    const row = messageRow("layout-row", "assistant", paragraph.repeat(4));
    let layout = LAYOUT;
    const estimate = createTimelineRowHeightEstimator(() => layout);
    const wide = estimate(row);
    layout = { ...LAYOUT, rowWidthPx: 360 };
    expect(estimate(row)).toBeGreaterThan(wide);
  });
  it("does not reuse another thread's measurement for a matching row id", () => {
    const row = messageRow("shared-id", "assistant", "Done.");
    rememberTimelineRowHeight(row.id, LAYOUT, 500, { namespace: "thread-a", row });
    expect(
      createTimelineRowHeightEstimator(() => LAYOUT, { namespace: "thread-b" })(row),
    ).toBeLessThan(100);
  });
  it("re-estimates content that grew while the thread was not mounted", () => {
    const row = messageRow("grown-row", "assistant", "Done.");
    rememberTimelineRowHeight(row.id, LAYOUT, 72, { ...CACHE, row });
    const changed = messageRow(row.id, "assistant", paragraph.repeat(20));
    expect(createTimelineRowHeightEstimator(() => LAYOUT, CACHE)(changed)).toBeGreaterThan(1000);
  });
  it("does not carry an expanded user message into a collapsed remount", () => {
    const row = messageRow("expanded-row", "user", "word ".repeat(300));
    rememberTimelineRowHeight(row.id, LAYOUT, 2000, { ...CACHE, row, allowed: false });
    expect(createTimelineRowHeightEstimator(() => LAYOUT, CACHE)(row)).toBeLessThan(500);
  });
  it("does not persist synthetic worktree rows with mutable steps", () => {
    const row: MessagesTimelineRow = {
      kind: "worktree-setup",
      id: "worktree-setup-row",
      steps: [],
      open: true,
    };
    rememberTimelineRowHeight(row.id, LAYOUT, 1000, { ...CACHE, row });
    expect(createTimelineRowHeightEstimator(() => LAYOUT, CACHE)(row)).toBeLessThan(100);
  });
  it("bounds estimation to the prefix instead of scanning unseen text", () => {
    const prefix = "Bounded prose text. ".repeat(300).slice(0, 4096);
    const prose = messageRow("budget-prose", "assistant", prefix + "a".repeat(1_000_000));
    const breaks = messageRow("budget-breaks", "assistant", prefix + "\n".repeat(1_000_000));
    expect(estimateTimelineRowHeight(prose, LAYOUT)).toBe(
      estimateTimelineRowHeight(breaks, LAYOUT),
    );
  });

  it("remembers measured heights for rich settled rows with code, synara-ui, work entries, and diffs", () => {
    const richAssistant: Extract<MessagesTimelineRow, { kind: "message" }> = {
      kind: "message",
      id: "rich-assistant-1",
      createdAt: "2026-10-11T12:00:00.000Z",
      message: {
        id: MessageId.makeUnsafe("rich-assistant-1"),
        role: "assistant",
        text: 'Summary with `inline.ts` and code:\n\n```ts\nconst x = 1;\n```\n\n```synara-ui\n{"blocks":[]}\n```',
        createdAt: "2026-10-11T12:00:00.000Z",
        streaming: false,
      },
      durationStart: "2026-10-11T12:00:00.000Z",
      showAssistantCopyButton: true,
      assistantCopyStreaming: false,
      turnHeader: {
        elapsed: "5s",
        endedAt: "2026-10-11T12:00:05.000Z",
        outcome: "completed",
        reason: null,
        resumedBy: null,
      },
      assistantTurnDiffSummary: {
        turnId: TurnId.makeUnsafe("turn-rich-1"),
        completedAt: "2026-10-11T12:00:05.000Z",
        files: [{ path: "apps/web/src/a.ts", additions: 10, deletions: 2 }],
      },
    };
    const settledWorkRow: MessagesTimelineRow = {
      kind: "work",
      id: "settled-work-1",
      createdAt: "2026-10-11T12:00:00.000Z",
      groupedEntries: [
        {
          id: "cmd-1",
          createdAt: "2026-10-11T12:00:00.000Z",
          label: "Ran tests",
          tone: "tool",
          toolStatus: "completed",
        },
      ],
    };
    const runningWorkRow: MessagesTimelineRow = {
      kind: "work",
      id: "running-work-1",
      createdAt: "2026-10-11T12:00:00.000Z",
      groupedEntries: [
        {
          id: "cmd-2",
          createdAt: "2026-10-11T12:00:00.000Z",
          label: "Running tests",
          tone: "tool",
          toolStatus: "running",
        },
      ],
    };

    rememberTimelineRowHeight(richAssistant.id, LAYOUT, 987, {
      namespace: "rich-thread",
      row: richAssistant,
    });
    rememberTimelineRowHeight(settledWorkRow.id, LAYOUT, 144, {
      namespace: "rich-thread",
      row: settledWorkRow,
    });
    rememberTimelineRowHeight(runningWorkRow.id, LAYOUT, 222, {
      namespace: "rich-thread",
      row: runningWorkRow,
    });

    const estimator = createTimelineRowHeightEstimator(() => LAYOUT, { namespace: "rich-thread" });
    expect(estimator(richAssistant)).toBe(987);
    expect(estimator(settledWorkRow)).toBe(144);
    expect(estimator(runningWorkRow)).not.toBe(222);

    const changedFilesGrew: MessagesTimelineRow = {
      ...richAssistant,
      assistantTurnDiffSummary: {
        ...richAssistant.assistantTurnDiffSummary!,
        files: [
          ...richAssistant.assistantTurnDiffSummary!.files,
          { path: "apps/web/src/b.ts", additions: 5, deletions: 0 },
        ],
      },
    };
    expect(estimator(changedFilesGrew)).not.toBe(987);
  });
});
