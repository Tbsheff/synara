import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileReactModule } from "~/test/reactCompiler";

const PR_DOCK_MODULES = [
  "PullRequestDockPane.tsx",
  "PullRequestDetailPanel.tsx",
  "PullRequestDockInfoRail.tsx",
  "GitHubItemHeader.tsx",
  "PullRequestCodeTab.tsx",
  "PullRequestSummaryTab.tsx",
  "GitHubLabelChips.tsx",
  "PullRequestCommentCard.tsx",
  "PullRequestMarkdown.tsx",
] as const;

describe("PR right dock React Compiler coverage", () => {
  for (const filename of PR_DOCK_MODULES) {
    it(`compiles ${filename} without bailouts`, () => {
      const events = compileReactModule(join(import.meta.dirname, filename));
      const errors = events
        .filter((event) => event.kind === "CompileError")
        .map(
          (event) =>
            `${event.fnName ?? "<anonymous>"}: ${event.detail?.reason ?? event.detail?.description ?? "unknown"}`,
        );
      expect(events.filter((event) => event.kind === "PipelineError")).toEqual([]);
      expect(errors).toEqual([]);
      expect(events.some((event) => event.kind === "CompileSuccess")).toBe(true);
    }, 60_000);
  }
});
