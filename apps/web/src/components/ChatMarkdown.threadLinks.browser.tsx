import "../index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ThreadId,
  type PullRequestCheckStatus,
  type PullRequestDetail,
  type PullRequestDetailInput,
} from "@synara/contracts";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

const pullRequestDetailMock =
  vi.fn<(input: PullRequestDetailInput) => Promise<PullRequestDetail>>();

const mockNativeApi = {
  pullRequests: {
    detail: pullRequestDetailMock,
  },
};

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => mockNativeApi,
  ensureNativeApi: () => mockNativeApi,
}));

import { useTheme } from "../hooks/useTheme";
import ChatMarkdown from "./ChatMarkdown";
import { getChatTranscriptTextStyle } from "./chat/chatTypography";

const WRAPPED_THREAD_LINKS_MARKDOWN = [
  "Six parallel threads are running: [Smooth thread scrolling](thread://thread-1) · [Optimize message submission](thread://thread-2) · [Reduce idle and active CPU](thread://thread-3) · [Overhaul inline visuals](thread://thread-4) · [Refine hub right panel](thread://thread-5) · [Fix composer typing layout shifts](thread://thread-6) — plus [PR #104](https://github.com/Tbsheff/synara/pull/104).",
  "",
  "Finished checking [Fix inline pill overlap](thread://thread-single) inside a normal prose sentence.",
].join("\n");

const NARROW_SPLIT_MARKDOWN =
  "Narrow split check: [Refactor transcript virtualization and eliminate every layout measurement jank frame across long sessions](thread://thread-long) · [Smooth thread scrolling](thread://thread-1) · [Optimize message submission](thread://thread-2).";

function ThemeModeEffect({ mode }: { mode: "dark" | "light" }) {
  const { setTheme } = useTheme();
  useEffect(() => {
    setTheme(mode);
  }, [mode, setTheme]);
  return null;
}

function groupPillRectsByRow(pills: ReadonlyArray<HTMLElement>): DOMRect[][] {
  const rows: DOMRect[][] = [];
  for (const pill of pills) {
    const rect = pill.getBoundingClientRect();
    const row = rows.find((candidate) => Math.abs(candidate[0]!.top - rect.top) < 6);
    if (row) {
      row.push(rect);
    } else {
      rows.push([rect]);
    }
  }
  rows.sort((a, b) => a[0]!.top - b[0]!.top);
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
  }
  return rows;
}

function makePullRequestDetail(
  repository: string,
  number: number,
  checkStatuses: ReadonlyArray<PullRequestCheckStatus>,
): PullRequestDetail {
  return {
    projectId: null,
    projectTitle: null,
    workspaceRoot: null,
    repository,
    number,
    title: `PR #${number}`,
    body: "",
    url: `https://github.com/${repository}/pull/${number}`,
    author: null,
    state: "open",
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeability: "mergeable",
    mergeStateStatus: "CLEAN",
    reviewDecision: null,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
    headBranch: `feat-${number}`,
    baseBranch: "main",
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    mergedAt: null,
    closedAt: null,
    maintainerCanModify: false,
    reviewers: [],
    labels: [],
    checks: checkStatuses.map((status, index) => ({
      name: `check-${index + 1}`,
      status,
      description: null,
      url: null,
      startedAt: null,
      completedAt: null,
    })),
    comments: [],
    commentsTruncated: false,
    commentsIncomplete: false,
    commits: [],
    mergeCapabilities: {
      merge: false,
      squash: false,
      rebase: false,
      deleteBranchOnMerge: false,
    },
    stack: null,
    stackMetadataIncomplete: false,
  };
}

function resolveCssVarColor(variableName: string, container: HTMLElement): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${variableName})`;
  container.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

describe("ChatMarkdown inline thread and PR link pills", () => {
  beforeEach(() => {
    pullRequestDetailMock.mockReset();
    pullRequestDetailMock.mockImplementation(({ repository, number }) =>
      Promise.resolve(makePullRequestDetail(repository, number, [])),
    );
  });

  afterEach(() => {
    localStorage.removeItem("synara:theme");
    document.documentElement.classList.remove("dark");
    vi.restoreAllMocks();
  });

  for (const theme of ["dark", "light"] as const) {
    it(`keeps wrapped thread:// and PR pills vertically separated without underlines in ${theme} mode`, async () => {
      await page.viewport(960, 720);
      const onOpenThread = vi.fn();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const mounted = await render(
        <QueryClientProvider client={queryClient}>
          <ThemeModeEffect mode={theme} />
          <div className="bg-background p-4 text-foreground" style={{ width: 520 }}>
            <div data-testid="wrapped-paragraph">
              <ChatMarkdown
                text={WRAPPED_THREAD_LINKS_MARKDOWN}
                cwd={undefined}
                style={getChatTranscriptTextStyle(14)}
                onOpenThread={onOpenThread}
              />
            </div>
          </div>
        </QueryClientProvider>,
      );

      try {
        await vi.waitFor(() => {
          expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark");
        });

        const container = mounted.getByTestId("wrapped-paragraph").element();
        const firstParagraph = container.querySelector("p");
        expect(firstParagraph).not.toBeNull();

        const pills = [
          ...firstParagraph!.querySelectorAll<HTMLElement>(
            ".chat-markdown-thread-link, .chat-markdown-pr-link",
          ),
        ];
        expect(pills).toHaveLength(7);

        const rows = groupPillRectsByRow(pills);
        expect(rows.length).toBeGreaterThanOrEqual(3);

        for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
          const row = rows[rowIndex]!;
          for (let colIndex = 1; colIndex < row.length; colIndex++) {
            expect(row[colIndex]!.left).toBeGreaterThanOrEqual(row[colIndex - 1]!.right);
          }
          if (rowIndex > 0) {
            const prevBottom = Math.max(...rows[rowIndex - 1]!.map((rect) => rect.bottom));
            const nextTop = Math.min(...row.map((rect) => rect.top));
            expect(nextTop).toBeGreaterThanOrEqual(prevBottom + 4);
          }
        }

        for (const pill of pills) {
          const label = pill.querySelector<HTMLElement>(".chat-markdown-entity-pill__label");
          expect(label).not.toBeNull();
          expect(getComputedStyle(pill).textDecorationLine).toBe("none");
          expect(getComputedStyle(label!).textDecorationLine).toBe("none");
        }

        await mounted.getByRole("button", { name: "Optimize message submission" }).click();
        expect(onOpenThread).toHaveBeenCalledWith(ThreadId.makeUnsafe("thread-2"));
      } finally {
        await mounted.unmount();
        queryClient.clear();
      }
    });
  }

  it("truncates long thread titles cleanly on one line in a narrow split pane without overlap", async () => {
    await page.viewport(960, 720);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mounted = await render(
      <QueryClientProvider client={queryClient}>
        <ThemeModeEffect mode="dark" />
        <div
          data-testid="narrow-pane"
          className="bg-background p-4 text-foreground"
          style={{ width: 320 }}
        >
          <ChatMarkdown
            text={NARROW_SPLIT_MARKDOWN}
            cwd={undefined}
            style={getChatTranscriptTextStyle(14)}
            onOpenThread={() => {}}
          />
        </div>
      </QueryClientProvider>,
    );

    try {
      await vi.waitFor(() => {
        expect(document.documentElement.classList.contains("dark")).toBe(true);
      });

      const pane = mounted.getByTestId("narrow-pane").element();
      const paneRect = pane.getBoundingClientRect();
      const pills = [...pane.querySelectorAll<HTMLElement>(".chat-markdown-thread-link")];
      expect(pills).toHaveLength(3);

      const longPill = pills[0]!;
      const longLabel = longPill.querySelector<HTMLElement>(".chat-markdown-entity-pill__label")!;
      const longRect = longPill.getBoundingClientRect();

      expect(longLabel.scrollWidth).toBeGreaterThan(longLabel.clientWidth);
      expect(longRect.right).toBeLessThanOrEqual(paneRect.right + 1);
      expect(longRect.height).toBeLessThanOrEqual(26);

      const rows = groupPillRectsByRow(pills);
      expect(rows.length).toBeGreaterThanOrEqual(2);
      for (let rowIndex = 1; rowIndex < rows.length; rowIndex++) {
        const prevBottom = Math.max(...rows[rowIndex - 1]!.map((rect) => rect.bottom));
        const nextTop = Math.min(...rows[rowIndex]!.map((rect) => rect.top));
        expect(nextTop).toBeGreaterThanOrEqual(prevBottom + 4);
      }
    } finally {
      await mounted.unmount();
      queryClient.clear();
    }
  });

  for (const theme of ["dark", "light"] as const) {
    it(`colors PR pills by check status without changing pill height in ${theme} mode`, async () => {
      await page.viewport(960, 720);
      let resolvePending!: (detail: PullRequestDetail) => void;
      const pendingPromise = new Promise<PullRequestDetail>((resolve) => {
        resolvePending = resolve;
      });
      pullRequestDetailMock.mockImplementation(({ repository, number }) => {
        if (number === 19349) {
          return Promise.resolve(makePullRequestDetail(repository, number, ["success", "success"]));
        }
        if (number === 19350) {
          return Promise.resolve(makePullRequestDetail(repository, number, ["success", "failure"]));
        }
        if (number === 19351) {
          return pendingPromise;
        }
        return Promise.resolve(makePullRequestDetail(repository, number, ["pending"]));
      });

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const markdown = [
        "Passing [PR #19349](https://github.com/Tbsheff/synara/pull/19349),",
        "duplicate [PR #19349 files](https://github.com/Tbsheff/synara/pull/19349/files),",
        "failing [PR #19350](https://github.com/Tbsheff/synara/pull/19350),",
        "loading [PR #19351](https://github.com/Tbsheff/synara/pull/19351),",
        "pending [PR #19352](https://github.com/Tbsheff/synara/pull/19352).",
      ].join(" ");

      const mounted = await render(
        <QueryClientProvider client={queryClient}>
          <ThemeModeEffect mode={theme} />
          <div
            data-testid="pr-status-pane"
            className="bg-background p-4 text-foreground"
            style={{ width: 640 }}
          >
            <ChatMarkdown text={markdown} cwd={undefined} style={getChatTranscriptTextStyle(14)} />
          </div>
        </QueryClientProvider>,
      );

      try {
        await vi.waitFor(() => {
          expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark");
        });

        const pane = mounted.getByTestId("pr-status-pane").element() as HTMLElement;
        const pills = [...pane.querySelectorAll<HTMLElement>(".chat-markdown-pr-link")];
        expect(pills).toHaveLength(5);
        const [passPill, duplicatePassPill, failPill, loadingPill, pendingPill] = pills;

        expect(loadingPill!.dataset.checkStatus).toBe("neutral");

        await vi.waitFor(() => {
          expect(passPill!.dataset.checkStatus).toBe("success");
          expect(duplicatePassPill!.dataset.checkStatus).toBe("success");
          expect(failPill!.dataset.checkStatus).toBe("failure");
          expect(pendingPill!.dataset.checkStatus).toBe("neutral");
        });

        const expectedSuccessColor = resolveCssVarColor("--status-success", pane);
        const expectedFailureColor = resolveCssVarColor("--status-failure", pane);
        const passIcon = passPill!.querySelector<SVGElement>(".chat-markdown-entity-pill__icon")!;
        const failIcon = failPill!.querySelector<SVGElement>(".chat-markdown-entity-pill__icon")!;
        const pendingIcon = pendingPill!.querySelector<SVGElement>(
          ".chat-markdown-entity-pill__icon",
        )!;

        expect(getComputedStyle(passIcon).color).toBe(expectedSuccessColor);
        expect(getComputedStyle(failIcon).color).toBe(expectedFailureColor);
        expect(getComputedStyle(pendingIcon).color).not.toBe(expectedSuccessColor);
        expect(getComputedStyle(pendingIcon).color).not.toBe(expectedFailureColor);

        const neutralHeight = pendingPill!.getBoundingClientRect().height;
        expect(Math.abs(passPill!.getBoundingClientRect().height - neutralHeight)).toBeLessThan(
          0.5,
        );
        expect(Math.abs(failPill!.getBoundingClientRect().height - neutralHeight)).toBeLessThan(
          0.5,
        );

        const callsFor19349 = pullRequestDetailMock.mock.calls.filter(
          ([input]) => input.number === 19349,
        );
        expect(callsFor19349).toHaveLength(1);

        resolvePending(makePullRequestDetail("Tbsheff/synara", 19351, ["cancelled"]));
        await vi.waitFor(() => {
          expect(loadingPill!.dataset.checkStatus).toBe("failure");
        });
      } finally {
        await mounted.unmount();
        queryClient.clear();
      }
    });
  }
});
