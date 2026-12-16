import "../index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThreadId } from "@synara/contracts";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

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

describe("ChatMarkdown inline thread and PR link pills", () => {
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
});
