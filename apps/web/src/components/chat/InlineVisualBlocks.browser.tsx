import "../../index.css";

import { type InlineVisualSpec, type NativeApi, ThreadId } from "@synara/contracts";
import { act, type CSSProperties, StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { userEvent } from "vitest/browser";
import { afterEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import ChatMarkdown from "../ChatMarkdown";
import { InlineVisualBlocks } from "./InlineVisualBlocks";

const THREAD_ID = ThreadId.makeUnsafe("thread-visual-blocks");
let visualCount = 0;

let cleanup: (() => Promise<void>) | null = null;
async function unmountBlocks() {
  await cleanup?.();
  cleanup = null;
}

afterEach(async () => {
  await unmountBlocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mountBlocks(
  source: InlineVisualSpec | string,
  onSendChoice = vi.fn(),
  failure?: unknown,
  width = 640,
  onOpenThread?: (threadId: ThreadId) => void,
  strictMode = false,
) {
  visualCount += 1;
  const visualId = `vis_${String(visualCount).padStart(32, "0")}`;
  vi.stubGlobal("nativeApi", {
    orchestration: {
      getInlineVisual: vi.fn(async () => {
        if (failure !== undefined) throw failure;
        return {
          visualId,
          html: typeof source === "string" ? source : JSON.stringify(source),
        };
      }),
    },
  } as unknown as NativeApi);
  const client = new QueryClient();
  const content = (
    <QueryClientProvider client={client}>
      <div style={{ width, "--app-font-size-chat": "14px" } as CSSProperties}>
        <InlineVisualBlocks
          threadId={THREAD_ID}
          visual={{
            visualId,
            format: "components",
            title: "Test visual",
            height: 200,
            byteLength: 10,
            sha256: "a".repeat(64),
          }}
          actions={{ cwd: undefined, onSendChoice, ...(onOpenThread ? { onOpenThread } : {}) }}
        />
      </div>
    </QueryClientProvider>
  );
  const screen = await render(strictMode ? <StrictMode>{content}</StrictMode> : content);
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };
  return { screen, onSendChoice };
}

it("recomputes calculator outputs as the reader edits an input", async () => {
  const { screen } = await mountBlocks({
    blocks: [
      {
        type: "calculator",
        inputs: [
          { id: "total", label: "Bill", value: 90 },
          { id: "people", label: "People", value: 3 },
        ],
        outputs: [
          { id: "each", label: "Each", formula: "total / people", prefix: "$", decimals: 2 },
          { label: "Each with tip", formula: "each * 1.1", prefix: "$", decimals: 2 },
        ],
      },
    ],
  });
  await expect.element(screen.getByText("$30.00")).toBeVisible();
  await expect.element(screen.getByText("$33.00")).toBeVisible();

  const people = screen.getByLabelText("People");
  await userEvent.clear(people);
  await userEvent.type(people, "4");

  await expect.element(screen.getByText("$22.50")).toBeVisible();
  await expect.element(screen.getByText("$24.75")).toBeVisible();
});

const change = (label: string) =>
  [...document.querySelectorAll('[role="listitem"]')]
    .find((item) => item.textContent?.startsWith(label))
    ?.textContent?.replace(/\s+/g, " ");

it("draws a before/after bar as one item with its change", async () => {
  const { screen } = await mountBlocks({
    blocks: [
      {
        type: "bar-chart",
        unit: "ms",
        baselineLabel: "Prima",
        valueLabel: "Dopo",
        better: "lower",
        items: [
          { label: "Cold open", value: 279, baseline: 329 },
          { label: "Scripting", value: 674, baseline: 459 },
        ],
      },
    ],
  });
  await expect.element(screen.getByText("Prima")).toBeVisible();
  expect(change("Cold open")).toContain("329 → 279 ms");
  expect(change("Cold open")).toContain("-15%");
  expect(change("Scripting")).toContain("+47%");
  const row = screen.getByRole("listitem").elements()[0]!;
  const label = screen.getByText("Cold open").element().getBoundingClientRect();
  const bar = row.lastElementChild!.getBoundingClientRect();
  expect(bar.top + bar.height / 2).toBeGreaterThan(label.top);
  expect(bar.top + bar.height / 2).toBeLessThan(label.bottom);
});

it("sends one follow-up choice and then holds the others", async () => {
  const { screen, onSendChoice } = await mountBlocks({
    blocks: [
      {
        type: "choices",
        options: [
          { label: "Fix it now", message: "Please fix the regression now." },
          { label: "Explain more" },
        ],
      },
    ],
  });

  await screen.getByRole("button", { name: /Fix it now/ }).click();

  expect(onSendChoice).toHaveBeenCalledExactlyOnceWith("Please fix the regression now.");
  await expect.element(screen.getByRole("button", { name: /Explain more/ })).toBeDisabled();
});

const firstColumn = () =>
  [...document.querySelectorAll("tbody tr td:first-child")].map((cell) => cell.textContent);

it("switches tabs and sorts a table by a numeric column", async () => {
  const { screen } = await mountBlocks({
    blocks: [
      {
        type: "tabs",
        tabs: [
          {
            label: "Sizes",
            blocks: [
              {
                type: "table",
                columns: [{ label: "Package" }, { label: "KB", format: "number" }],
                rows: [
                  ["shared", 402],
                  ["web", 1840],
                  ["server", 1120],
                ],
              },
            ],
          },
          { label: "Notes", blocks: [{ type: "markdown", text: "Shiki is the biggest." }] },
        ],
      },
    ],
  });
  await expect.element(screen.getByText("shared")).toBeVisible();
  expect(firstColumn()).toEqual(["shared", "web", "server"]);

  await screen.getByRole("button", { name: "KB" }).click();
  expect(firstColumn()).toEqual(["web", "server", "shared"]);

  await screen.getByRole("tab", { name: "Notes" }).click();
  await expect.element(screen.getByText("Shiki is the biggest.")).toBeVisible();
  await expect.element(screen.getByText("shared")).not.toBeVisible();
  expect(screen.getByRole("table").query()).toBeNull();
});

interface LayoutShiftPerformanceEntry extends PerformanceEntry {
  readonly value: number;
}

async function waitAnimationFrames(count = 6) {
  for (let i = 0; i < count; i += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

it("keeps zero layout shift across 4-tab buttons and 3-tab capsule switches", async () => {
  const fourTabSpec: InlineVisualSpec = {
    subtitle: "Four views with different heights",
    footnote: "Measured in Chromium",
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
                text: "Switching tabs should never shift card height or sibling tab labels.",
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
  };

  const compactThreeTabSpec: InlineVisualSpec = {
    blocks: [
      {
        type: "tabs",
        tabs: [
          { label: "Summary", blocks: [{ type: "markdown", text: "Short." }] },
          {
            label: "Details",
            blocks: [
              {
                type: "list",
                style: "bullets",
                items: [
                  { title: "Item one", detail: "First detail line with extra context" },
                  { title: "Item two", detail: "Second detail line with extra context" },
                  { title: "Item three", detail: "Third detail line with extra context" },
                  { title: "Item four", detail: "Fourth detail line with extra context" },
                ],
              },
            ],
          },
          { label: "Notes", blocks: [{ type: "markdown", text: "Just a brief note." }] },
        ],
      },
    ],
  };

  for (const [spec, labels] of [
    [fourTabSpec, ["Overview", "Breakdown", "Metrics", "Checklist"]],
    [compactThreeTabSpec, ["Summary", "Details", "Notes"]],
  ] as const) {
    visualCount += 1;
    const visualId = `vis_${String(visualCount).padStart(32, "0")}`;
    vi.stubGlobal("nativeApi", {
      orchestration: {
        getInlineVisual: vi.fn(async () => ({ visualId, html: JSON.stringify(spec) })),
      },
    } as unknown as NativeApi);
    const client = new QueryClient();
    const screen = await render(
      <QueryClientProvider client={client}>
        <div style={{ width: 640, "--app-font-size-chat": "14px" } as CSSProperties}>
          <InlineVisualBlocks
            threadId={THREAD_ID}
            visual={{
              visualId,
              format: "components",
              title: "Tab stability",
              height: 200,
              byteLength: 10,
              sha256: "a".repeat(64),
            }}
            actions={{ cwd: undefined }}
          />
          <div data-testid="after-visual">Following sibling content</div>
        </div>
      </QueryClientProvider>,
    );
    cleanup = async () => {
      await screen.unmount();
      client.clear();
    };

    await expect.element(screen.getByRole("tab", { name: labels[0] })).toBeVisible();
    await waitAnimationFrames();

    const card = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
    const below = document.querySelector<HTMLElement>('[data-testid="after-visual"]')!;
    const buttons = labels.map(
      (label) => screen.getByRole("tab", { name: label }).element() as HTMLButtonElement,
    );
    const initialHeight = card.getBoundingClientRect().height;
    const initialBelowTop = below.getBoundingClientRect().top;
    const initialButtons = buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, width: rect.width };
    });

    const shifts: LayoutShiftPerformanceEntry[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        shifts.push(entry as LayoutShiftPerformanceEntry);
      }
    });
    observer.observe({ type: "layout-shift", buffered: false });

    try {
      for (const label of [...labels.slice(1), labels[0]]) {
        (screen.getByRole("tab", { name: label }).element() as HTMLButtonElement).click();
        await waitAnimationFrames();

        expect(card.getBoundingClientRect().height).toBeCloseTo(initialHeight, 2);
        expect(below.getBoundingClientRect().top).toBeCloseTo(initialBelowTop, 2);
        buttons.forEach((button, index) => {
          const rect = button.getBoundingClientRect();
          expect(rect.x).toBeCloseTo(initialButtons[index]!.x, 2);
          expect(rect.width).toBeCloseTo(initialButtons[index]!.width, 2);
        });
      }
      const clsTotal = shifts.reduce((sum, entry) => sum + entry.value, 0);
      expect(clsTotal).toBe(0);
    } finally {
      observer.disconnect();
    }

    await unmountBlocks();
  }
});

it("says so when the stored spec is not one this client can draw", async () => {
  const { screen } = await mountBlocks(JSON.stringify({ blocks: [{ type: "hologram" }] }));
  await expect.element(screen.getByText("This visual needs a newer Synara.")).toBeVisible();
});

it("consumes a choice synchronously even if two clicks arrive before React renders", async () => {
  const { screen, onSendChoice } = await mountBlocks({
    blocks: [{ type: "choices", options: [{ label: "Continue" }, { label: "Wait" }] }],
  });
  await expect.element(screen.getByRole("button", { name: /Continue/ })).toBeVisible();
  const button = screen.getByRole("button", { name: /Continue/ }).element() as HTMLButtonElement;
  await act(() => {
    button.click();
    button.click();
  });
  expect(onSendChoice).toHaveBeenCalledExactlyOnceWith("Continue");
});

it("does not offer retry for a permanently missing component document", async () => {
  const { screen } = await mountBlocks(
    { blocks: [{ type: "markdown", text: "Unavailable" }] },
    vi.fn(),
    { message: "missing", retryable: false },
  );
  await expect.element(screen.getByText("Visual unavailable.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry" }).query()).toBeNull();
});

it("draws losses to the left and gains to the right of the zero axis", async () => {
  const { screen } = await mountBlocks({
    blocks: [
      {
        type: "bar-chart",
        items: [
          { label: "Loss", value: -100 },
          { label: "Gain", value: 100 },
        ],
      },
    ],
  });
  await expect.element(screen.getByText("Loss", { exact: true })).toBeVisible();
  const rows = screen.getByRole("listitem").elements();
  const loss = rows[0]!.querySelector<HTMLElement>('span[style*="width"]')!.getBoundingClientRect();
  const gain = rows[1]!.querySelector<HTMLElement>('span[style*="width"]')!.getBoundingClientRect();
  expect(gain.left).toBeCloseTo(loss.right, 1);
});

it("preserves the visual choices layout on the left-to-right transcript", async () => {
  const { screen } = await mountBlocks({
    blocks: [{ type: "choices", options: [{ label: "أكد الاختيار" }] }],
  });

  const button = screen.getByRole("button", { name: /أكد الاختيار/ });
  await expect.element(button).toBeVisible();
  const row = button.element();
  expect(row.firstElementChild!.getBoundingClientRect().right).toBeLessThan(
    row.getBoundingClientRect().left + row.getBoundingClientRect().width / 2,
  );
});

it("wraps long stat figures instead of cutting them and lines tiles up across a row", async () => {
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "stats",
          items: [
            { label: "Streaming WAL (#2494)", value: "-66% to -91%", detail: "29.3 MB → 9.9 MB" },
            {
              label: "Projection catch-up across fifty thousand events",
              value: "4.87× faster",
              detail: "25.71 ms → 5.28 ms (50k events) after the projector batches its writes",
            },
          ],
        },
      ],
    },
    vi.fn(),
    undefined,
    340,
  );
  await expect.element(screen.getByText("-66% to -91%")).toBeVisible();
  const figures = ["-66% to -91%", "4.87× faster"].map(
    (text) => screen.getByText(text).element() as HTMLElement,
  );
  for (const figure of figures) {
    expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth);
    expect(getComputedStyle(figure).textOverflow).not.toBe("ellipsis");
  }
  const [first, second] = figures.map((figure) => figure.getBoundingClientRect());
  expect(second!.left).toBeGreaterThan(first!.right);
  expect(second!.top).toBeCloseTo(first!.top, 0);
  const detail = screen.getByText(/after the projector batches its writes/).element();
  expect(getComputedStyle(detail).webkitLineClamp).toBe("none");
});

it("stacks a wide table into labeled rows when the visual is narrow", async () => {
  const spec: InlineVisualSpec = {
    blocks: [
      {
        type: "table",
        columns: [{ label: "Change" }, { label: "Before" }, { label: "After" }],
        rows: [
          ["#2614 · Desktop close", "270 ms macOS hide fade", "Instant hide"],
          ["#2688 · Working set", "80 ms before", "Lower allocation"],
        ],
      },
    ],
  };
  const narrow = await mountBlocks(spec, vi.fn(), undefined, 340);
  await expect.element(narrow.screen.getByText("Instant hide")).toBeVisible();
  const cell = narrow.screen.getByText("Instant hide").element();
  expect(getComputedStyle(cell, "::before").content).toBe('"After"');
  const sort = narrow.screen.getByRole("button", { name: "Before" });
  await expect.element(sort).toBeVisible();
  await userEvent.click(sort);
  await expect.poll(() => document.querySelector("tbody tr")?.textContent).toContain("#2688");
  await unmountBlocks();

  const wide = await mountBlocks(spec, vi.fn(), undefined, 640);
  await expect.element(wide.screen.getByText("Instant hide")).toBeVisible();
  expect(
    getComputedStyle(wide.screen.getByText("Instant hide").element(), "::before").content,
  ).toBe("none");
  await expect.element(wide.screen.getByRole("button", { name: "Before" })).toBeVisible();
  await unmountBlocks();

  const short = await mountBlocks(
    {
      blocks: [
        {
          type: "table",
          columns: [{ label: "PR" }, { label: "Area" }, { label: "Status" }],
          rows: [["#2614", "Desktop", "Merged"]],
        },
      ],
    },
    vi.fn(),
    undefined,
    340,
  );
  await expect.element(short.screen.getByText("Merged")).toBeVisible();
  expect(getComputedStyle(short.screen.getByText("Desktop").element(), "::before").content).toBe(
    "none",
  );
});

const PANEL_SPEC: InlineVisualSpec = {
  subtitle: "main vs this branch",
  footnote: "M4 Max, median of 5 runs",
  blocks: [
    {
      type: "stats",
      items: [
        { label: "Cold start", value: "-63%", detail: "1.2 s → 0.4 s", lead: true },
        { label: "Bundle", value: "1.84 MB" },
        { label: "Tests", value: "4,210" },
      ],
    },
    {
      type: "table",
      columns: [{ label: "PR" }, { label: "Status", tones: { Merged: "success" } }],
      rows: [["#2494", "Merged"]],
    },
    { type: "choices", options: [{ label: "Ship it" }] },
  ],
};

it("frames data under the title with its subtitle, lead figure, status pills, and source", async () => {
  const { screen } = await mountBlocks(PANEL_SPEC);
  await expect.element(screen.getByRole("heading", { name: "Test visual" })).toBeVisible();
  await expect.element(screen.getByText("main vs this branch")).toBeVisible();
  await expect.element(screen.getByText("M4 Max, median of 5 runs")).toBeVisible();

  const lead = screen.getByText("-63%").element();
  const figure = screen.getByText("1.84 MB").element();
  expect(parseFloat(getComputedStyle(lead).fontSize)).toBeGreaterThan(
    parseFloat(getComputedStyle(figure).fontSize) * 1.5,
  );
  expect(lead.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    figure.getBoundingClientRect().top,
  );

  const pill = screen.getByText("Merged").element();
  expect(getComputedStyle(pill).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");

  const panel = screen.getByRole("heading", { name: "Test visual" }).element().closest("section")!;
  expect(panel.contains(screen.getByRole("button", { name: /Ship it/ }).element())).toBe(false);
});

it("copies the visual's data as Markdown", async () => {
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const { screen } = await mountBlocks(PANEL_SPEC);
  await userEvent.click(screen.getByRole("button", { name: "Copy data" }));
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  const copied = writeText.mock.calls[0]![0];
  expect(copied).toContain("### Test visual");
  expect(copied).toContain("- **Cold start:** -63% (1.2 s → 0.4 s)");
  expect(copied).toContain("| #2494 | Merged |");
  expect(copied).not.toContain("Ship it");
});

it("expands the visual into a dialog and closes it", async () => {
  const { screen } = await mountBlocks(PANEL_SPEC);
  await userEvent.click(screen.getByRole("button", { name: "Expand" }));
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByRole("heading", { name: "Test visual" })).toBeVisible();
  await expect.element(dialog.getByText("1.84 MB")).toBeVisible();
  expect(dialog.getByRole("button", { name: "Expand" }).query()).toBeNull();
  expect(dialog.getByRole("button", { name: /Ship it/ }).query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => screen.getByRole("dialog").query()).toBeNull();
});

it("shares edits between the expanded panel and the inline visual", async () => {
  const { screen } = await mountBlocks({
    blocks: [
      {
        type: "calculator",
        inputs: [{ id: "people", label: "People", value: 3 }],
        outputs: [{ label: "Each", formula: "90 / people", prefix: "$", decimals: 2 }],
      },
      { type: "list", style: "checklist", items: [{ title: "Check totals" }] },
    ],
  });
  await expect.element(screen.getByText("$30.00")).toBeVisible();
  const inlinePeople = screen.getByLabelText("People");
  await userEvent.clear(inlinePeople);
  await userEvent.type(inlinePeople, "5");
  await userEvent.click(screen.getByRole("button", { name: "Expand" }));

  const dialog = screen.getByRole("dialog");
  await expect.element(dialog.getByText("$18.00")).toBeVisible();
  const expandedPeople = dialog.getByLabelText("People");
  await userEvent.clear(expandedPeople);
  await userEvent.type(expandedPeople, "4");
  await userEvent.click(dialog.getByRole("checkbox", { name: "Check totals" }));
  await expect.element(dialog.getByText("$22.50")).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog.query()).toBeNull();
  await expect.element(screen.getByText("$22.50")).toBeVisible();
  await expect.element(screen.getByRole("checkbox", { name: "Check totals" })).toBeChecked();
});

it("keeps a near-total drop from rounding to -100%", async () => {
  await mountBlocks({
    blocks: [
      {
        type: "bar-chart",
        unit: "ms",
        better: "lower",
        items: [
          { label: "Transpile", value: 0.04, baseline: 21.68 },
          { label: "Hide fade", value: 0, baseline: 270 },
        ],
      },
    ],
  });
  await vi.waitFor(() => expect(change("Transpile")).toContain("-99.8%"));
  expect(change("Hide fade")).toContain("-100%");
});

it("keeps wide LR diagrams readable with horizontal scroll containment, hover highlight, and fit toggle", async () => {
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "diagram",
          title: "Streaming pipeline",
          direction: "LR",
          nodes: [
            { id: "n1", label: "Token Stream", shape: "pill", tone: "accent" },
            { id: "n2", label: "Prefix Cache" },
            { id: "n3", label: "Valid JSON?", shape: "diamond" },
            { id: "n4", label: "Layout LRU" },
            { id: "n5", label: "SVG Renderer", tone: "success" },
          ],
          edges: [
            { from: "n1", to: "n2", label: "chunk" },
            { from: "n2", to: "n3" },
            { from: "n3", to: "n4", label: "yes" },
            { from: "n4", to: "n5" },
          ],
        },
      ],
    },
    vi.fn(),
    undefined,
    560,
  );

  await expect.element(screen.getByText("Token Stream")).toBeVisible();
  const figure = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
  const svg = figure.querySelector<SVGSVGElement>('svg[role="img"]')!;
  const viewBoxWidth = svg.viewBox.baseVal.width;
  const renderedWidth = svg.getBoundingClientRect().width;
  expect(renderedWidth / viewBoxWidth).toBeGreaterThanOrEqual(0.9);

  const scroller = svg.parentElement!;
  expect(scroller.getBoundingClientRect().right).toBeLessThanOrEqual(
    figure.getBoundingClientRect().right + 1,
  );
  expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);

  const nodeGroup = svg.querySelector<SVGGElement>('[aria-label="Token Stream"]')!;
  const farNodeGroup = svg.querySelector<SVGGElement>('[aria-label="SVG Renderer"]')!;
  await userEvent.hover(nodeGroup);
  await expect
    .poll(() => Number.parseFloat(getComputedStyle(farNodeGroup).opacity))
    .toBeLessThan(0.5);

  await userEvent.click(screen.getByRole("button", { name: "Expand" }));
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("Fitted")).toBeVisible();
  const zoomToggle = dialog.getByRole("button", { name: "100%" });
  await expect.element(zoomToggle).toBeVisible();
  await userEvent.click(zoomToggle);
  await expect.element(dialog.getByText("Actual size")).toBeVisible();
  await expect.element(dialog.getByRole("button", { name: "Fit" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

it("contains wide tables and choices with zero horizontal bleed and supports line-chart keyboard scrubbing", async () => {
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "table",
          title: "Benchmark matrix",
          columns: [
            { label: "Suite" },
            { label: "Before (ms)", format: "number" },
            { label: "After (ms)", format: "number" },
            { label: "Delta", format: "percent" },
            { label: "Status", tones: { Pass: "success" } },
          ],
          rows: [
            ["Initial mount (wide LR)", 18.4, 6.2, -66.3, "Pass"],
            ["Virtualized remount", 12.1, 0.4, -96.7, "Pass"],
          ],
          highlightRow: 1,
        },
        {
          type: "line-chart",
          title: "Frame time",
          unit: "ms",
          labels: ["T0", "T1", "T2", "T3"],
          series: [{ name: "p95", values: [18, 12, 7, 5] }],
        },
        {
          type: "choices",
          prompt: "Next action",
          options: [{ label: "Keep polish" }],
        },
      ],
    },
    vi.fn(),
    undefined,
    600,
  );

  await expect.element(screen.getByText("Benchmark matrix")).toBeVisible();
  const figure = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
  const figureRect = figure.getBoundingClientRect();
  const panel = figure.querySelector<HTMLElement>("section")!;
  expect(panel.getBoundingClientRect().left).toBeGreaterThanOrEqual(figureRect.left - 1);
  expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(figureRect.right + 1);

  const tableRows = panel.querySelectorAll<HTMLTableRowElement>("tbody tr");
  const lastRowRect = tableRows[tableRows.length - 1]!.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  expect(Math.abs(lastRowRect.left - panelRect.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(lastRowRect.right - panelRect.right)).toBeLessThanOrEqual(1);

  const choiceBtn = screen.getByRole("button", { name: /Keep polish/ }).element();
  expect(choiceBtn.getBoundingClientRect().left).toBeGreaterThanOrEqual(figureRect.left - 1);
  expect(choiceBtn.getBoundingClientRect().right).toBeLessThanOrEqual(figureRect.right + 1);

  const chartSvg = document.querySelector<SVGSVGElement>('svg[aria-label="Frame time"]')!;
  chartSvg.focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect.element(screen.getByText("12 ms")).toBeVisible();
});

it("keeps flat tables borderless between body rows, prevents wrapping short status pills, and wires thread links", async () => {
  const onOpenThread = vi.fn();
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "table",
          title: "Worker threads",
          columns: [{ label: "Thread" }, { label: "Branch" }, { label: "Status" }],
          rows: [
            ["[Overhaul Gen UI](thread://thread-42)", "synara/redesign-gen-ui", "Still working"],
            ["[Fix scroll](thread://thread-99)", "a1b2c3d", "Merged"],
          ],
        },
      ],
    },
    vi.fn(),
    undefined,
    600,
  );
  await expect.element(screen.getByText("Still working")).toBeVisible();
  const statusCell = screen.getByText("Still working").element().closest("td")!;
  expect(getComputedStyle(statusCell).whiteSpace).toBe("nowrap");
  const firstBodyRow = document.querySelector<HTMLTableRowElement>("tbody tr")!;
  expect(getComputedStyle(firstBodyRow).borderBottomWidth).toBe("0px");
  expect(screen.getByText("synara/redesign-gen-ui").element().tagName).toBe("CODE");
  expect(screen.getByText("a1b2c3d").element().tagName).toBe("CODE");
  expect(onOpenThread).not.toHaveBeenCalled();
});

it("renders all 8 new Arc UI block types and keeps tab panel height stable with zero shift", async () => {
  const sampleSvg =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='60'><rect width='120' height='60' fill='%232563eb'/></svg>";
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "tabs",
          tabs: [
            {
              label: "Overview",
              blocks: [
                {
                  type: "stats",
                  items: [
                    {
                      label: "Throughput",
                      value: "1,420/s",
                      trend: "up",
                      tone: "success",
                      sparkline: [10, 14, 13, 18, 22, 27],
                    },
                  ],
                },
                {
                  type: "donut-chart",
                  title: "Bundle split",
                  unit: "KB",
                  items: [
                    { label: "Core", value: 420 },
                    { label: "Charts", value: 180 },
                  ],
                },
              ],
            },
            {
              label: "Short",
              blocks: [{ type: "markdown", text: "Compact tab body." }],
            },
          ],
        },
        {
          type: "slope-chart",
          title: "Latency shift",
          unit: "ms",
          fromLabel: "v1",
          toLabel: "v2",
          better: "lower",
          items: [
            { label: "Mount", from: 42, to: 18, highlight: true },
            { label: "Scrub", from: 16, to: 4 },
          ],
        },
        {
          type: "gauge",
          label: "Health",
          value: 92,
          max: 100,
          unit: "%",
          thresholds: { warn: 70, danger: 95 },
        },
        {
          type: "activity-heatmap",
          title: "Daily runs",
          unit: "runs",
          items: [
            { date: "2026-12-01", value: 2 },
            { date: "2026-12-02", value: 5 },
            { date: "2026-12-03", value: 0 },
            { date: "2026-12-04", value: 9 },
            { date: "2026-12-05", value: 4 },
            { date: "2026-12-06", value: 7 },
            { date: "2026-12-07", value: 3 },
          ],
        },
        {
          type: "timeline",
          title: "Deploy trace",
          items: [
            { title: "Build", timestamp: "12:01", status: "done" },
            { title: "Verify", timestamp: "12:03", status: "current", detail: "Running Chromium" },
          ],
        },
        {
          type: "json-viewer",
          title: "Payload",
          data: { status: "ok", retries: 2, nested: { ready: true } },
        },
        {
          type: "image-compare",
          title: "Visual diff",
          before: { src: sampleSvg, label: "Before" },
          after: { src: sampleSvg, label: "After" },
        },
        {
          type: "tree-table",
          title: "Packages",
          columns: [{ label: "Name" }, { label: "KB", format: "number" }],
          rows: [
            {
              id: "web",
              cells: ["apps/web", 620],
              expanded: false,
              children: [{ id: "arc", cells: ["chat/arc", 48] }],
            },
          ],
        },
      ],
    },
    vi.fn(),
    undefined,
    640,
  );

  await expect.element(screen.getByText("Bundle split")).toBeVisible();
  const slopeBefore = screen.getByText("Latency shift").element().getBoundingClientRect().top;
  await screen.getByRole("tab", { name: "Short" }).click();
  await expect.element(screen.getByText("Compact tab body.")).toBeVisible();
  const slopeAfter = screen.getByText("Latency shift").element().getBoundingClientRect().top;
  expect(Math.abs(slopeAfter - slopeBefore)).toBeLessThanOrEqual(1);

  await expect.element(screen.getByRole("meter", { name: "Health" })).toBeVisible();
  await expect.element(screen.getByRole("grid", { name: "Daily runs" })).toBeVisible();
  await expect.element(screen.getByText("Running Chromium")).toBeVisible();
  await expect.element(screen.getByRole("tree", { name: "JSON viewer" })).toBeVisible();
  await expect
    .element(screen.getByRole("slider", { name: "Compare before and after" }))
    .toBeVisible();

  await expect.element(screen.getByText("apps/web")).toBeVisible();
  expect(screen.getByText("chat/arc").query()).toBeNull();
  await screen.getByRole("button", { name: "Expand row" }).click();
  await expect.element(screen.getByText("chat/arc")).toBeVisible();
});

function textRect(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

it("keeps compare table labels, values, and the Recommended pill inside their cells at 480px and 640px", async () => {
  const spec: InlineVisualSpec = {
    subtitle: "Provision is start until a command runs",
    blocks: [
      {
        type: "compare",
        options: [
          {
            title: "Cloudflare",
            subtitle: "standard-2, measured",
            highlight: true,
            points: [
              { label: "Provision", value: "5792 ms" },
              { label: "Exec ready", value: "448 ms" },
              { label: "Clone", value: "577 ms" },
            ],
          },
          {
            title: "Modal",
            subtitle: "Profile active, not run",
            points: [
              { label: "Provision", value: "Not run" },
              { label: "Exec ready", value: "Not run" },
              { label: "Clone", value: "Not run" },
            ],
          },
        ],
      },
    ],
  };

  for (const width of [480, 640]) {
    await unmountBlocks();
    visualCount += 1;
    const visualId = `vis_${String(visualCount).padStart(32, "0")}`;
    vi.stubGlobal("nativeApi", {
      orchestration: {
        getInlineVisual: vi.fn(async () => ({
          visualId,
          html: JSON.stringify(spec),
        })),
      },
    } as unknown as NativeApi);
    const client = new QueryClient();
    const screen = await render(
      <QueryClientProvider client={client}>
        <div
          className="chat-markdown"
          style={{ width, "--app-font-size-chat": "14px" } as CSSProperties}
        >
          <InlineVisualBlocks
            threadId={THREAD_ID}
            visual={{
              visualId,
              format: "components",
              title: "Sandbox timings",
              height: 200,
              byteLength: 10,
              sha256: "a".repeat(64),
            }}
            actions={{ cwd: undefined, onSendChoice: vi.fn() }}
          />
        </div>
      </QueryClientProvider>,
    );
    cleanup = async () => {
      await screen.unmount();
      client.clear();
    };

    await expect.element(screen.getByRole("table")).toBeVisible();

    const table = screen.getByRole("table").element() as HTMLTableElement;
    expect(getComputedStyle(table).display).toBe("table");

    const headerCells = [...table.querySelectorAll<HTMLTableCellElement>("thead th")];
    expect(headerCells).toHaveLength(3);
    const [, highlightedHeader, secondHeader] = headerCells as [
      HTMLTableCellElement,
      HTMLTableCellElement,
      HTMLTableCellElement,
    ];
    const highlightedHeaderRect = highlightedHeader.getBoundingClientRect();
    const secondHeaderRect = secondHeader.getBoundingClientRect();

    const recommendedPill = [...highlightedHeader.querySelectorAll("span")].find((node) =>
      node.textContent?.includes("Recommended"),
    )!;
    expect(recommendedPill).toBeDefined();
    const pillRect = recommendedPill.getBoundingClientRect();

    expect(pillRect.left).toBeGreaterThanOrEqual(highlightedHeaderRect.left - 0.5);
    expect(pillRect.right).toBeLessThanOrEqual(highlightedHeaderRect.right + 0.5);
    expect(pillRect.top).toBeGreaterThanOrEqual(highlightedHeaderRect.top - 0.5);
    expect(pillRect.bottom).toBeLessThanOrEqual(highlightedHeaderRect.bottom + 0.5);
    expect(pillRect.right).toBeLessThanOrEqual(secondHeaderRect.left - 8);

    const execReadyRow = [...table.querySelectorAll<HTMLTableRowElement>("tbody tr")].find((row) =>
      row.textContent?.includes("Exec ready"),
    )!;
    const [criteriaCell, firstValueCell] = [
      ...execReadyRow.querySelectorAll<HTMLTableCellElement>("td"),
    ] as [HTMLTableCellElement, HTMLTableCellElement];
    const criteriaTextRect = textRect(criteriaCell);
    const firstValueTextRect = textRect(firstValueCell);

    expect(criteriaTextRect.right).toBeLessThanOrEqual(firstValueTextRect.left - 12);
    expect(criteriaTextRect.right).toBeLessThanOrEqual(
      criteriaCell.getBoundingClientRect().right + 0.5,
    );
  }

  await unmountBlocks();
  visualCount += 1;
  const wideVisualId = `vis_${String(visualCount).padStart(32, "0")}`;
  const wideSpec: InlineVisualSpec = {
    blocks: [
      {
        type: "compare",
        options: [
          {
            title: "Cloudflare",
            subtitle: "standard-2, measured",
            highlight: true,
            points: [{ label: "Exec ready", value: "448 ms" }],
          },
          {
            title: "Modal",
            subtitle: "Profile active, not run",
            points: [{ label: "Exec ready", value: "Not run" }],
          },
          {
            title: "Fly Machines",
            subtitle: "shared-cpu-2x",
            points: [{ label: "Exec ready", value: "612 ms" }],
          },
          {
            title: "Daytona",
            subtitle: "small-us-east",
            points: [{ label: "Exec ready", value: "740 ms" }],
          },
        ],
      },
    ],
  };
  vi.stubGlobal("nativeApi", {
    orchestration: {
      getInlineVisual: vi.fn(async () => ({
        visualId: wideVisualId,
        html: JSON.stringify(wideSpec),
      })),
    },
  } as unknown as NativeApi);
  const wideClient = new QueryClient();
  const wideScreen = await render(
    <QueryClientProvider client={wideClient}>
      <div
        className="chat-markdown"
        style={{ width: 480, "--app-font-size-chat": "14px" } as CSSProperties}
      >
        <InlineVisualBlocks
          threadId={THREAD_ID}
          visual={{
            visualId: wideVisualId,
            format: "components",
            title: "Wide compare",
            height: 200,
            byteLength: 10,
            sha256: "a".repeat(64),
          }}
          actions={{ cwd: undefined, onSendChoice: vi.fn() }}
        />
      </div>
    </QueryClientProvider>,
  );
  cleanup = async () => {
    await wideScreen.unmount();
    wideClient.clear();
  };

  await expect.element(wideScreen.getByRole("table")).toBeVisible();
  const wideTable = wideScreen.getByRole("table").element() as HTMLTableElement;
  const scrollContainer = wideTable.parentElement!;
  expect(scrollContainer.scrollWidth).toBeGreaterThan(scrollContainer.clientWidth);
  const wideCells = [...wideTable.querySelectorAll<HTMLTableCellElement>("tbody tr td")];
  for (let i = 0; i < wideCells.length - 1; i += 1) {
    const leftText = textRect(wideCells[i]!);
    const rightText = textRect(wideCells[i + 1]!);
    expect(leftText.right).toBeLessThanOrEqual(rightText.left - 12);
  }
});

it("renders https and thread:// markdown links in list item titles across all four list styles", async () => {
  const onOpenThread = vi.fn();
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "list",
          style: "bullets",
          items: [
            {
              title: "[Compare card fix](https://github.com/Tbsheff/synara/pull/41)",
              detail: "Merged when you clicked Yes.",
            },
            {
              title: "[Modal bench](thread://agent-3ab1e65cf7a05a7fe4bd3066f227b9cb)",
              detail: "Still running.",
            },
          ],
        },
        {
          type: "list",
          style: "numbered",
          items: [{ title: "[Docs](https://example.com/docs)" }],
        },
        {
          type: "list",
          style: "steps",
          items: [{ title: "[Step thread](thread://agent-step-1)", status: "current" }],
        },
        {
          type: "list",
          style: "checklist",
          items: [{ title: "[Checklist PR](https://github.com/Tbsheff/synara/pull/42)" }],
        },
      ],
    },
    vi.fn(),
    undefined,
    640,
    onOpenThread,
  );

  const prLink = screen.getByRole("link", { name: "Compare card fix" });
  await expect.element(prLink).toBeVisible();
  expect(prLink.element().getAttribute("href")).toBe("https://github.com/Tbsheff/synara/pull/41");

  const threadButton = screen.getByRole("button", { name: "Modal bench" });
  await expect.element(threadButton).toBeVisible();
  await userEvent.click(threadButton);
  expect(onOpenThread).toHaveBeenCalledWith(
    ThreadId.makeUnsafe("agent-3ab1e65cf7a05a7fe4bd3066f227b9cb"),
  );

  const docsLink = screen.getByRole("link", { name: "Docs" });
  await expect.element(docsLink).toBeVisible();
  expect(docsLink.element().getAttribute("href")).toBe("https://example.com/docs");

  const stepButton = screen.getByRole("button", { name: "Step thread" });
  await expect.element(stepButton).toBeVisible();
  await userEvent.click(stepButton);
  expect(onOpenThread).toHaveBeenCalledWith(ThreadId.makeUnsafe("agent-step-1"));

  const checklistLink = screen.getByRole("link", { name: "Checklist PR" });
  await expect.element(checklistLink).toBeVisible();
  expect(checklistLink.element().getAttribute("href")).toBe(
    "https://github.com/Tbsheff/synara/pull/42",
  );

  const figureText = document.querySelector<HTMLElement>(
    "[data-inline-visual-blocks]",
  )!.textContent;
  expect(figureText).not.toContain("](");
  expect(figureText).not.toContain("thread://");
  expect(figureText).not.toContain("https://");

  const titleRect = prLink.element().getBoundingClientRect();
  const detailRect = screen
    .getByText("Merged when you clicked Yes.")
    .element()
    .getBoundingClientRect();
  expect(detailRect.top - titleRect.bottom).toBeLessThanOrEqual(8);
});

it("drives reactive stats, table filter/highlight, markdown, when visibility, and diagram highlight from controls in a grid with zero CLS", async () => {
  const { screen } = await mountBlocks(
    {
      state: { workers: 4, tier: "all", showAlert: false },
      blocks: [
        {
          type: "controls",
          title: "Simulation",
          items: [
            { kind: "slider", bind: "workers", label: "Workers", min: 1, max: 10, step: 1 },
            {
              kind: "segmented",
              bind: "tier",
              label: "Tier",
              options: [
                { label: "All", value: "all" },
                { label: "Edge", value: "edge" },
                { label: "Core", value: "core" },
              ],
            },
            { kind: "toggle", bind: "showAlert", label: "Show note" },
          ],
        },
        {
          type: "grid",
          columns: 2,
          blocks: [
            {
              type: "stats",
              items: [
                {
                  label: "Capacity",
                  valueExpr: "workers * 25",
                  unit: "req/s",
                  detail: "{{workers}} workers · {{tier}}",
                },
              ],
            },
            {
              type: "diagram",
              direction: "LR",
              nodes: [
                { id: "edge", label: "Edge" },
                { id: "core", label: "Core" },
              ],
              edges: [{ from: "edge", to: "core" }],
              activeNodeExpr: "tier == 'core' ? 'core' : 'edge'",
            },
          ],
        },
        {
          type: "markdown",
          text: "Active tier: **{{tier}}** at **{{workers * 25}} req/s**.",
        },
        {
          type: "callout",
          when: "showAlert",
          tone: "info",
          title: "Live note",
          text: "Running {{workers}} workers.",
        },
        {
          type: "table",
          columns: [{ label: "Service" }, { label: "Tier" }, { label: "Cost", format: "number" }],
          rows: [
            ["CDN", "edge", 10],
            ["API", "core", 40],
            ["Queue", "core", 80],
          ],
          filterExpr: "tier == 'all' || tier == c1",
          highlightRowExpr: "c2 >= workers * 10",
        },
      ],
    },
    vi.fn(),
    undefined,
    720,
  );

  await expect.element(screen.getByText("100 req/s").first()).toBeVisible();
  await expect.element(screen.getByText("4 workers · all")).toBeVisible();
  await expect.element(screen.getByText("CDN")).toBeVisible();
  await expect.element(screen.getByText("API")).toBeVisible();
  expect(screen.getByText("Live note").query()).toBeNull();
  expect(document.querySelector('[data-diagram-node-id="edge"]')?.getAttribute("data-active")).toBe(
    "true",
  );
  await waitAnimationFrames(6);

  const shifts: Array<LayoutShiftPerformanceEntry & { readonly hadRecentInput?: boolean }> = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      shifts.push(entry as LayoutShiftPerformanceEntry & { readonly hadRecentInput?: boolean });
    }
  });
  observer.observe({ type: "layout-shift", buffered: false });

  try {
    const slider = screen.getByRole("slider", { name: "Workers" }).element() as HTMLInputElement;
    slider.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    await expect.poll(() => Number(slider.value)).toBe(6);
    await waitAnimationFrames(4);
    await expect.element(screen.getByText("150 req/s").first()).toBeVisible();
    await expect.element(screen.getByText("6 workers · all")).toBeVisible();
    expect(document.querySelectorAll('tbody tr[data-highlighted="true"]')).toHaveLength(1);
    expect(shifts.reduce((sum, entry) => sum + entry.value, 0)).toBe(0);

    await userEvent.click(screen.getByRole("radio", { name: "Core" }));
    await waitAnimationFrames(4);

    await expect.element(screen.getByText("API")).toBeVisible();
    expect(screen.getByText("CDN").query()).toBeNull();
    expect(
      document.querySelector('[data-diagram-node-id="core"]')?.getAttribute("data-active"),
    ).toBe("true");
    expect(
      document.querySelector('[data-diagram-node-id="edge"]')?.getAttribute("data-active"),
    ).toBeNull();
    expect(
      shifts.filter((entry) => !entry.hadRecentInput).reduce((sum, entry) => sum + entry.value, 0),
    ).toBe(0);

    await userEvent.click(screen.getByRole("switch", { name: "Show note" }));
    await expect.element(screen.getByText("Live note")).toBeVisible();
    await expect.element(screen.getByText("Running 6 workers.")).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    await expect.element(screen.getByText("100 req/s").first()).toBeVisible();
    await expect.element(screen.getByText("CDN")).toBeVisible();
    expect(screen.getByText("Live note").query()).toBeNull();
  } finally {
    observer.disconnect();
  }
});

it("switches Diff / Original / Revised views with zero overflow and zero CLS at narrow and wide widths", async () => {
  for (const width of [360, 720] as const) {
    const { screen } = await mountBlocks(
      {
        blocks: [
          {
            type: "diff",
            title: "Retry wrapper",
            filename: "src/retry.ts",
            original: [
              "export async function fetchData(url: string) {",
              "  const response = await fetch(url);",
              "  return response.json();",
              "}",
            ].join("\n"),
            revised: [
              "export async function fetchData(url: string, attempts = 3) {",
              "  for (let i = 0; i < attempts; i += 1) {",
              "    const response = await fetch(url);",
              "    if (response.ok) return response.json();",
              "  }",
              "  throw new Error(`Failed after ${attempts} attempts`);",
              "}",
            ].join("\n"),
          },
        ],
      },
      vi.fn(),
      undefined,
      width,
    );

    const diffTab = screen.getByRole("tab", { name: "Diff" });
    const origTab = screen.getByRole("tab", { name: "Original" });
    const revTab = screen.getByRole("tab", { name: "Revised" });
    await expect.element(diffTab).toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText("+6")).toBeVisible();
    await expect.element(screen.getByText("-3")).toBeVisible();
    await waitAnimationFrames(6);

    const figure = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
    const initialHeight = figure.getBoundingClientRect().height;
    expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth + 1);

    const shifts: Array<LayoutShiftPerformanceEntry & { readonly hadRecentInput?: boolean }> = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        shifts.push(entry as LayoutShiftPerformanceEntry & { readonly hadRecentInput?: boolean });
      }
    });
    observer.observe({ type: "layout-shift", buffered: false });

    try {
      await userEvent.click(origTab);
      await waitAnimationFrames(6);
      await expect.element(origTab).toHaveAttribute("aria-selected", "true");
      await expect
        .poll(() =>
          document
            .querySelector('[data-inline-visual-diff-view="original"]')
            ?.closest('[role="tabpanel"]')
            ?.hasAttribute("hidden"),
        )
        .toBe(false);
      expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth + 1);
      expect(figure.getBoundingClientRect().height).toBeCloseTo(initialHeight, 2);

      await userEvent.click(revTab);
      await waitAnimationFrames(6);
      await expect.element(revTab).toHaveAttribute("aria-selected", "true");
      await expect
        .poll(() =>
          document
            .querySelector('[data-inline-visual-diff-view="revised"]')
            ?.closest('[role="tabpanel"]')
            ?.hasAttribute("hidden"),
        )
        .toBe(false);
      expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth + 1);
      expect(figure.getBoundingClientRect().height).toBeCloseTo(initialHeight, 2);

      await userEvent.click(diffTab);
      await waitAnimationFrames(6);
      await expect.element(diffTab).toHaveAttribute("aria-selected", "true");
      expect(figure.getBoundingClientRect().height).toBeCloseTo(initialHeight, 2);
      expect(shifts.reduce((sum, entry) => sum + entry.value, 0)).toBe(0);
    } finally {
      observer.disconnect();
    }

    await unmountBlocks();
  }
});

it("synchronizes steps and timeline progression with a flat unframed diagram with zero overflow and zero CLS", async () => {
  const { screen } = await mountBlocks(
    {
      state: { step: 0 },
      blocks: [
        {
          type: "grid",
          columns: 2,
          blocks: [
            {
              type: "list",
              title: "Streaming pipeline",
              style: "steps",
              stepBind: "step",
              items: [
                { title: "Receive chunk", detail: "Append token delta", nodeId: "chunk" },
                { title: "Auto-close JSON", detail: "Balance brackets safely", nodeId: "parse" },
                { title: "Render visual", detail: "Commit React update", nodeId: "render" },
              ],
            },
            {
              type: "diagram",
              direction: "TD",
              stepBind: "step",
              nodes: [
                { id: "chunk", label: "Receive chunk" },
                { id: "parse", label: "Auto-close JSON" },
                { id: "render", label: "Render visual" },
              ],
              edges: [
                { from: "chunk", to: "parse" },
                { from: "parse", to: "render" },
              ],
            },
          ],
        },
        {
          type: "timeline",
          title: "Trace milestones",
          stepBind: "step",
          items: [
            { title: "T0 Chunk", timestamp: "0ms", nodeId: "chunk" },
            { title: "T1 Parse", timestamp: "2ms", nodeId: "parse" },
            { title: "T2 Paint", timestamp: "6ms", nodeId: "render" },
          ],
        },
      ],
    },
    vi.fn(),
    undefined,
    720,
  );

  await expect.element(screen.getByText("1 / 3").first()).toBeVisible();
  expect(
    document.querySelector('[data-diagram-node-id="chunk"]')?.getAttribute("data-active"),
  ).toBe("true");
  expect(
    document
      .querySelector(".inline-visual-diagram-svg")
      ?.closest(".inline-visual-card, .inline-visual-panel"),
  ).toBeNull();
  await waitAnimationFrames(6);

  const figure = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
  const figureRight = figure.getBoundingClientRect().right;
  for (const child of figure.querySelectorAll<HTMLElement>("[data-inline-visual-grid] > *")) {
    expect(child.getBoundingClientRect().right).toBeLessThanOrEqual(figureRight + 1);
  }

  const shifts: LayoutShiftPerformanceEntry[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) shifts.push(entry as LayoutShiftPerformanceEntry);
  });
  observer.observe({ type: "layout-shift", buffered: false });

  try {
    await userEvent.click(screen.getByRole("button", { name: "Next step" }).first());
    await waitAnimationFrames(4);
    await expect.element(screen.getByText("2 / 3").first()).toBeVisible();
    expect(
      document.querySelector('[data-diagram-node-id="parse"]')?.getAttribute("data-active"),
    ).toBe("true");

    await userEvent.click(screen.getByRole("button", { name: /T2 Paint/ }));
    await waitAnimationFrames(4);
    await expect.element(screen.getByText("3 / 3").first()).toBeVisible();
    expect(
      document.querySelector('[data-diagram-node-id="render"]')?.getAttribute("data-active"),
    ).toBe("true");
    expect(screen.getByRole("button", { name: "Next step" }).first()).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Previous step" }).first());
    await waitAnimationFrames(4);
    await expect.element(screen.getByText("2 / 3").first()).toBeVisible();
    expect(
      document.querySelector('[data-diagram-node-id="parse"]')?.getAttribute("data-active"),
    ).toBe("true");
    expect(shifts.reduce((sum, entry) => sum + entry.value, 0)).toBe(0);
  } finally {
    observer.disconnect();
  }
});

it("stacks short LR walkthrough diagrams vertically and wraps diff lines cleanly at 380px and 320px narrow panes", async () => {
  for (const width of [380, 320] as const) {
    const { screen } = await mountBlocks(
      {
        state: { step: 0 },
        blocks: [
          {
            type: "diff",
            title: "Close partial JSON blocks safely",
            filename: "apps/web/src/components/chat/streamingInlineVisual.logic.ts",
            language: "ts",
            original: [
              "export function parsePartialTail(raw: string): unknown {",
              "  if (!raw.endsWith('}')) {",
              "    return null;",
              "  }",
              "  return JSON.parse(raw);",
              "}",
            ].join("\n"),
            revised: [
              "export function parsePartialTail(raw: string): unknown {",
              "  const closed = autoCloseJsonPrefix(raw);",
              "  if (closed === null) {",
              "    return null;",
              "  }",
              "  return tryParseNormalizedBlock(closed);",
              "}",
            ].join("\n"),
          },
          {
            type: "diagram",
            title: "Execution Pipeline",
            direction: "LR",
            stepBind: "step",
            nodes: [
              { id: "parse", label: "Parse Stream", detail: "Auto-close prefix" },
              { id: "validate", label: "Normalize Spec", detail: "Bind state & AST" },
              { id: "render", label: "Render Surface", detail: "Zero-CLS updates" },
            ],
            edges: [
              { from: "parse", to: "validate" },
              { from: "validate", to: "render" },
            ],
          },
          {
            type: "list",
            title: "Walkthrough Steps",
            style: "steps",
            stepBind: "step",
            items: [
              { title: "Auto-close streaming prefix", nodeId: "parse" },
              { title: "Bind reactive expressions", nodeId: "validate" },
              { title: "Commit stable layout", nodeId: "render" },
            ],
          },
        ],
      },
      vi.fn(),
      undefined,
      width,
    );

    await expect.element(screen.getByRole("tab", { name: "Diff" })).toBeVisible();
    await waitAnimationFrames(8);

    const figure = document.querySelector<HTMLElement>("[data-inline-visual-blocks]")!;
    expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth + 1);

    const diffSection = document.querySelector<HTMLElement>("[data-diff-overflow]")!;
    expect(diffSection.getAttribute("data-diff-overflow")).toBe("wrap");
    const wrapButton = screen.getByRole("button", { name: "Wrap" });
    await expect.element(wrapButton).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(wrapButton);
    await waitAnimationFrames(4);
    expect(diffSection.getAttribute("data-diff-overflow")).toBe("scroll");
    await expect.element(wrapButton).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(wrapButton);
    await waitAnimationFrames(4);
    expect(diffSection.getAttribute("data-diff-overflow")).toBe("wrap");

    const svg = document.querySelector<SVGSVGElement>(".inline-visual-diagram-svg")!;
    expect(svg.getAttribute("data-diagram-orientation")).toBe("TD");
    const figureRect = figure.getBoundingClientRect();
    for (const nodeId of ["parse", "validate", "render"]) {
      const nodeEl = document.querySelector<SVGGElement>(`[data-diagram-node-id="${nodeId}"]`)!;
      const nodeRect = nodeEl.getBoundingClientRect();
      expect(nodeRect.left).toBeGreaterThanOrEqual(figureRect.left - 1);
      expect(nodeRect.right).toBeLessThanOrEqual(figureRect.right + 1);
    }

    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    await waitAnimationFrames(4);
    await expect.element(screen.getByText("2 / 3")).toBeVisible();
    expect(
      document.querySelector('[data-diagram-node-id="validate"]')?.getAttribute("data-active"),
    ).toBe("true");
    await unmountBlocks();
  }
});

it("renders diff code under React.StrictMode on desktop widths without requiring an options change", async () => {
  const { screen } = await mountBlocks(
    {
      blocks: [
        {
          type: "diff",
          title: "StrictMode desktop diff",
          filename: "apps/web/src/components/chat/streamingInlineVisual.logic.ts",
          language: "ts",
          original: "export const beforeValue = 1;",
          revised: "export const afterValue = 2;",
        },
      ],
    },
    vi.fn(),
    undefined,
    720,
    undefined,
    true,
  );

  await expect.element(screen.getByRole("tab", { name: "Diff" })).toBeVisible();
  await expect
    .poll(
      () => {
        const host = document.querySelector(
          '[data-inline-visual-diff-view="diff"] diffs-container',
        );
        return host?.shadowRoot?.querySelector("pre")?.textContent ?? "";
      },
      { timeout: 5_000 },
    )
    .toContain("afterValue");
});

it("loads both Library PNGs for the rendering thread and keeps the divider stable", async () => {
  const png = await fetch(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  ).then((response) => response.blob());
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    requests.push(new URL(input));
    return new Response(png);
  });
  const before = "file:///state/project-context/hub/library/a%20b.png";
  const after = "file:///state/project-context/hub/library/c.png";
  const { screen } = await mountBlocks(
    { blocks: [{ type: "image-compare", before: { src: before }, after: { src: after } }] },
    vi.fn(),
    undefined,
    300,
  );
  const slider = screen.getByRole("slider", { name: "Compare before and after" });
  await expect.element(slider).toBeVisible();
  const images = screen.getByRole("img").elements() as HTMLImageElement[];
  expect(images).toHaveLength(2);
  await Promise.all(images.map((image) => image.decode()));
  expect(requests.map((url) => url.searchParams.get("src")).toSorted()).toEqual([before, after]);
  for (const url of requests) {
    expect(url.pathname).toBe("/api/library/screenshot");
    expect(url.searchParams.get("threadId")).toBe(THREAD_ID);
  }
  const handle = slider.element() as HTMLElement;
  const frame = handle.parentElement!;
  const rect = frame.getBoundingClientRect();
  await userEvent.dragAndDrop(frame, frame, {
    sourcePosition: { x: 145, y: 80 },
    targetPosition: { x: 75, y: 80 },
  });
  expect(handle.getAttribute("aria-valuenow")).toBe("25");
  handle.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(handle.getAttribute("aria-valuenow")).toBe("26");
  await userEvent.keyboard("{End}");
  expect(handle.getAttribute("aria-valuenow")).toBe("100");
  expect(handle.getBoundingClientRect().right).toBeLessThanOrEqual(rect.right);
  await userEvent.keyboard("{Home}");
  expect(handle.getBoundingClientRect().left).toBeGreaterThanOrEqual(rect.left);
  expect(frame.getBoundingClientRect().height).toBe(rect.height);
});

it.each(["file:///private/denied.png", "data:image/png;base64,invalid"])(
  "replaces failed comparisons with a compact notice for %s",
  async (src) => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const { screen } = await mountBlocks({
      blocks: [{ type: "image-compare", before: { src }, after: { src } }],
    });
    const message = screen.getByText(/Check the links or Library access/);
    await expect.element(message).toBeVisible();
    expect(message.element().getBoundingClientRect().height).toBeLessThan(44);
    expect(screen.getByRole("slider").elements()).toHaveLength(0);
  },
);

it("keeps timeline grid columns, rail alignment, and row spacing inside chat markdown", async () => {
  const markdown = [
    "```synara-ui",
    JSON.stringify({
      blocks: [
        {
          type: "timeline",
          title: "Today, Dec 26",
          items: [
            {
              title: "No internet for about 64 minutes",
              timestamp: "9:04–10:08 AM",
              detail: "The eero still answered",
              status: "failed",
            },
            {
              title: "Almost no loss",
              timestamp: "10:09 AM–3:12 PM",
              detail: "One short blip at 12:06, on the Wi-Fi side",
              status: "done",
            },
            {
              title: "Wi-Fi delay went up",
              timestamp: "From 3:13 PM",
              detail: "Usually 6 ms, now often 13–26 ms, with jumps near 100 ms",
              status: "current",
            },
            {
              title: "14% of packets lost",
              timestamp: "3:22 PM",
              detail: "The eero lost none, so the fault is past the Wi-Fi",
              status: "failed",
            },
            {
              title: "0 of 550 packets lost",
              timestamp: "3:27 PM",
              detail: "Speed: 454 Mbps down, 35 Mbps up",
              status: "done",
            },
          ],
        },
      ],
    }),
    "```",
    "",
    "**What it means:** There may be two problems.",
  ].join("\n");

  const client = new QueryClient();
  const screen = await render(
    <QueryClientProvider client={client}>
      <div style={{ width: 640, "--app-font-size-chat": "14px" } as CSSProperties}>
        <ChatMarkdown cwd={undefined} text={markdown} />
      </div>
    </QueryClientProvider>,
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };

  await expect.element(screen.getByText("0 of 550 packets lost")).toBeVisible();
  const list = document.querySelector<HTMLOListElement>(".chat-markdown .inline-visual-blocks ol");
  expect(list).not.toBeNull();
  expect(getComputedStyle(list!).listStyleType).toBe("none");
  expect(getComputedStyle(list!).paddingLeft).toBe("0px");

  const items = [...list!.querySelectorAll<HTMLLIElement>(":scope > li")];
  expect(items).toHaveLength(5);

  const dotRects: DOMRect[] = [];
  const rowBottoms: number[] = [];
  const rowTops: number[] = [];

  for (const [index, item] of items.entries()) {
    const itemStyle = getComputedStyle(item);
    expect(itemStyle.display).toBe("grid");
    expect(itemStyle.position).toBe("relative");
    expect(parseFloat(itemStyle.marginTop)).toBe(0);
    expect(parseFloat(itemStyle.paddingBottom)).toBe(index < items.length - 1 ? 16 : 0);

    const [rail, dotWrap, body] = [...item.children] as [HTMLElement, HTMLElement, HTMLElement];
    const dotRect = dotWrap.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const titleEl = body.querySelector("span")!;
    const titleRect = textRect(titleEl);
    dotRects.push(dotRect);
    rowTops.push(bodyRect.top);
    rowBottoms.push(bodyRect.bottom);

    expect(bodyRect.left).toBeGreaterThanOrEqual(dotRect.right + 8);
    const dotCenterY = dotRect.top + dotRect.height / 2;
    expect(dotCenterY).toBeGreaterThanOrEqual(titleRect.top - 2);
    expect(dotCenterY).toBeLessThanOrEqual(titleRect.bottom + 2);

    if (index < items.length - 1) {
      const railRect = rail.getBoundingClientRect();
      expect(getComputedStyle(rail).display).not.toBe("none");
      expect(railRect.right).toBeLessThan(bodyRect.left);
      expect(railRect.top).toBeGreaterThanOrEqual(dotRect.top + dotRect.height / 2);
      expect(railRect.top).toBeGreaterThanOrEqual(dotRect.top);
      expect(railRect.left + railRect.width / 2).toBeCloseTo(dotRect.left + dotRect.width / 2, 0);
    } else {
      expect(getComputedStyle(rail).display).toBe("none");
    }
  }

  for (let index = 0; index < items.length - 1; index += 1) {
    expect(rowTops[index + 1]! - rowBottoms[index]!).toBeGreaterThanOrEqual(12);
    const railRect = (items[index]!.children[0] as HTMLElement).getBoundingClientRect();
    expect(railRect.top).toBeGreaterThanOrEqual(dotRects[0]!.top);
    expect(railRect.bottom).toBeLessThanOrEqual(dotRects[index + 1]!.bottom);
  }
});

it("handles narrow width, long titles, single item, no-detail rows, all statuses, and stepBind inside chat markdown", async () => {
  const markdown = [
    "```synara-ui",
    JSON.stringify({
      state: { step: 0 },
      blocks: [
        {
          type: "timeline",
          title: "Narrow statuses",
          items: [
            {
              title: "Gateway handshake timed out after three retries on the backup uplink",
              timestamp: "9:04–10:08 AM",
              status: "failed",
            },
            { title: "Switched back to primary fiber", timestamp: "10:09 AM", status: "done" },
            {
              title: "Watching Wi-Fi delay",
              timestamp: "From 3:13 PM",
              detail: "Holding steady",
              status: "current",
            },
            { title: "Run overnight soak", timestamp: "11:00 PM", status: "pending" },
          ],
        },
        {
          type: "timeline",
          title: "Single item",
          items: [{ title: "Only milestone", timestamp: "4:00 PM", status: "done" }],
        },
        {
          type: "timeline",
          title: "Interactive trace",
          stepBind: "step",
          items: [
            { title: "Inspect CSS cascade", timestamp: "Step 1" },
            { title: "Verify in Chrome", timestamp: "Step 2" },
          ],
        },
      ],
    }),
    "```",
  ].join("\n");

  const client = new QueryClient();
  const screen = await render(
    <QueryClientProvider client={client}>
      <div style={{ width: 360, "--app-font-size-chat": "14px" } as CSSProperties}>
        <ChatMarkdown cwd={undefined} text={markdown} />
      </div>
    </QueryClientProvider>,
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };

  await expect.element(screen.getByText("Verify in Chrome")).toBeVisible();
  const lists = [
    ...document.querySelectorAll<HTMLOListElement>(".chat-markdown .inline-visual-blocks ol"),
  ];
  expect(lists).toHaveLength(3);

  const [narrowList, singleList, stepList] = lists as [
    HTMLOListElement,
    HTMLOListElement,
    HTMLOListElement,
  ];
  const containerRight = narrowList.getBoundingClientRect().right;
  for (const item of narrowList.querySelectorAll<HTMLLIElement>(":scope > li")) {
    const [, dotWrap, body] = [...item.children] as [HTMLElement, HTMLElement, HTMLElement];
    const dotRect = dotWrap.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    expect(bodyRect.left).toBeGreaterThanOrEqual(dotRect.right + 8);
    expect(bodyRect.right).toBeLessThanOrEqual(containerRight + 1);
    const titleSpan = body.querySelector("span")!;
    const firstLineRange = document.createRange();
    firstLineRange.setStart(titleSpan.firstChild!, 0);
    firstLineRange.setEnd(titleSpan.firstChild!, Math.min(8, titleSpan.textContent?.length ?? 0));
    const firstLineRect = firstLineRange.getBoundingClientRect();
    const dotCenterY = dotRect.top + dotRect.height / 2;
    expect(dotCenterY).toBeGreaterThanOrEqual(firstLineRect.top - 2);
    expect(dotCenterY).toBeLessThanOrEqual(firstLineRect.bottom + 2);
  }

  const singleItem = singleList.querySelector<HTMLLIElement>(":scope > li")!;
  expect(getComputedStyle(singleItem).paddingBottom).toBe("0px");
  expect(getComputedStyle(singleItem.children[0] as HTMLElement).display).toBe("none");

  const stepButton = screen.getByRole("button", { name: /Verify in Chrome/ });
  const stepItem = stepList.querySelectorAll<HTMLLIElement>(":scope > li")[1]!;
  const [, stepDot, stepBtnEl] = [...stepItem.children] as [HTMLElement, HTMLElement, HTMLElement];
  const stepDotCenter =
    stepDot.getBoundingClientRect().top + stepDot.getBoundingClientRect().height / 2;
  const stepTitleRect = textRect(stepBtnEl.querySelector("span")!);
  expect(stepDotCenter).toBeGreaterThanOrEqual(stepTitleRect.top - 2);
  expect(stepDotCenter).toBeLessThanOrEqual(stepTitleRect.bottom + 2);

  await stepButton.click();
  expect(stepItem.getAttribute("aria-current")).toBe("step");
});

it("preserves CSS module styles and Tailwind or nested markdown visuals inside chat markdown", async () => {
  const markdown = [
    "```synara-ui",
    JSON.stringify({
      blocks: [
        {
          type: "tree-table",
          title: "Packages",
          columns: [{ label: "Package" }, { label: "Size KB", format: "number" }],
          rows: [
            {
              id: "web",
              cells: ["apps/web", 620],
              expanded: true,
              children: [{ id: "arc", cells: ["chat/arc", 48] }],
            },
          ],
        },
        {
          type: "callout",
          tone: "warning",
          title: "Notice",
          text: "Keep muted alert copy.",
        },
        {
          type: "gauge",
          label: "Health",
          value: 82,
          unit: "%",
          detail: "Centered gauge detail",
        },
        {
          type: "table",
          title: "Flat metrics",
          columns: [{ label: "Check" }, { label: "Ms", format: "number" }],
          rows: [
            ["Build", 420],
            ["Test", 180],
          ],
        },
        {
          type: "list",
          style: "bullets",
          items: [{ title: "First visual bullet" }, { title: "Second visual bullet" }],
        },
        {
          type: "markdown",
          text: "Prose intro.\n\n- Nested prose bullet\n- Second prose bullet\n\n| Col | Val |\n| --- | --- |\n| A | 1 |",
        },
      ],
    }),
    "```",
  ].join("\n");

  const client = new QueryClient();
  const screen = await render(
    <QueryClientProvider client={client}>
      <div
        className="text-foreground"
        style={
          {
            width: 640,
            "--app-font-size-chat": "14px",
            "--app-font-size-ui-xs": "11.5px",
          } as CSSProperties
        }
      >
        <ChatMarkdown cwd={undefined} text={markdown} />
      </div>
    </QueryClientProvider>,
  );
  cleanup = async () => {
    await screen.unmount();
    client.clear();
  };

  await expect.element(screen.getByText("Nested prose bullet")).toBeVisible();

  const treeTable = document.querySelector<HTMLTableElement>('table[role="treegrid"]')!;
  expect(treeTable.getBoundingClientRect().width).toBeGreaterThan(500);
  const treeHeaders = [...treeTable.querySelectorAll<HTMLTableCellElement>("thead th")];
  expect(getComputedStyle(treeHeaders[0]!).textAlign).toBe("left");
  expect(getComputedStyle(treeHeaders[1]!).textAlign).toBe("right");
  expect(parseFloat(getComputedStyle(treeHeaders[1]!).paddingInlineStart)).toBe(16);
  const treeCells = [
    ...treeTable.querySelectorAll<HTMLTableCellElement>("tbody tr:first-child td"),
  ];
  expect(parseFloat(getComputedStyle(treeCells[0]!).paddingTop)).toBe(8);
  expect(parseFloat(getComputedStyle(treeCells[1]!).paddingInlineStart)).toBe(16);
  expect(getComputedStyle(treeCells[0]!).borderBottomWidth).toBe("0px");

  const calloutBody = screen.getByText("Keep muted alert copy.").element();
  const calloutTitle = screen.getByText("Notice").element();
  expect(calloutBody.tagName).toBe("P");
  expect(parseFloat(getComputedStyle(calloutBody).marginTop)).toBe(0);
  expect(getComputedStyle(calloutBody).color).not.toBe(getComputedStyle(calloutTitle).color);

  const gaugeDetail = screen.getByText("Centered gauge detail").element();
  expect(gaugeDetail.tagName).toBe("P");
  expect(parseFloat(getComputedStyle(gaugeDetail).marginTop)).toBe(0);
  expect(getComputedStyle(gaugeDetail).textAlign).toBe("center");

  const flatTable = document.querySelector<HTMLTableElement>('table[role="table"]')!;
  const flatCell = flatTable.querySelector<HTMLTableCellElement>("tbody tr:first-child td")!;
  expect(parseFloat(getComputedStyle(flatCell).paddingTop)).toBe(10);
  expect(getComputedStyle(flatCell).borderBottomWidth).toBe("0px");

  const visualList = screen.getByText("First visual bullet").element().closest("ul")!;
  expect(getComputedStyle(visualList).listStyleType).toBe("none");
  expect(parseFloat(getComputedStyle(visualList).paddingLeft)).toBe(0);
  const secondVisualLi = visualList.querySelectorAll("li")[1]!;
  expect(parseFloat(getComputedStyle(secondVisualLi).marginTop)).toBe(0);

  const nestedUl = document.querySelector<HTMLUListElement>(".inline-visual-markdown ul")!;
  expect(getComputedStyle(nestedUl).listStyleType).toBe("disc");
  expect(parseFloat(getComputedStyle(nestedUl).paddingLeft)).toBeGreaterThanOrEqual(16);
  const nestedTd = document.querySelector<HTMLTableCellElement>(
    ".inline-visual-markdown tbody td",
  )!;
  expect(parseFloat(getComputedStyle(nestedTd).paddingTop)).toBeGreaterThan(0);
});
