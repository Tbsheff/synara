import "~/index.css";

import { MessageId, ThreadId, type HubWorkItem } from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { HubWorkItemCard } from "./HubWorkItemCard";

const sourceThreadId = ThreadId.makeUnsafe("hub-coordinator");
const sourceMessageId = MessageId.makeUnsafe("msg-1");
const workerThreadId = ThreadId.makeUnsafe("hub-worker");

function makeWorkItem(overrides: Partial<HubWorkItem> = {}): HubWorkItem {
  return {
    id: "hub-work-spacing-1",
    sourceThreadId,
    sourceMessageId,
    title: "Make thread scrolling 100x smoother",
    workerThreadId,
    state: "working",
    queueReason: null,
    resultSummary: null,
    progress: {
      revision: 1,
      summary: "Profiling frame pacing in MessagesTimeline.",
      steps: [
        { id: "profile", text: "Capture frame trace", status: "completed" },
        { id: "fix", text: "Eliminate layout thrash", status: "inProgress" },
      ],
    },
    revision: 1,
    createdAt: "2026-12-16T18:00:00.000Z",
    updatedAt: "2026-12-16T18:00:00.000Z",
    ...overrides,
  };
}

describe("HubWorkItemCard", () => {
  it("renders a quiet card container with aligned, separately focusable controls and link affordance", async () => {
    const onOpenThread = vi.fn();
    const screen = await render(
      <div className="dark w-[640px] bg-background p-4">
        <HubWorkItemCard item={makeWorkItem()} onOpenThread={onOpenThread} />
      </div>,
    );
    try {
      const card = document.querySelector<HTMLElement>(
        'article[aria-label="Work: Make thread scrolling 100x smoother"]',
      );
      expect(card).not.toBeNull();

      const toggleButton = page.getByRole("button", {
        name: "Show progress for Make thread scrolling 100x smoother",
      });
      const titleButton = page.getByRole("button", {
        name: "Make thread scrolling 100x smoother",
        exact: true,
      });
      const statusLabel = page.getByText("Working", { exact: true });

      await expect.element(toggleButton).toBeInTheDocument();
      await expect.element(titleButton).toBeInTheDocument();
      await expect.element(statusLabel).toBeInTheDocument();

      const cardEl = card!;
      const toggleEl = toggleButton.element() as HTMLElement;
      const titleEl = titleButton.element() as HTMLElement;
      const titleTextEl = titleEl.querySelector("span")!;
      const statusEl = statusLabel.element().parentElement!.parentElement!;

      const cardStyle = getComputedStyle(cardEl);
      expect(cardEl.dataset.interactive).toBe("true");
      expect(cardStyle.boxShadow).not.toBe("none");
      expect(Number.parseFloat(cardStyle.borderTopLeftRadius)).toBeGreaterThanOrEqual(8);
      expect(titleEl.querySelector("svg")).not.toBeNull();

      const titleRect = titleEl.getBoundingClientRect();
      const titleTextRect = titleTextEl.getBoundingClientRect();
      const toggleRect = toggleEl.getBoundingClientRect();
      const statusRect = statusEl.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();

      expect(titleTextRect.left - titleRect.left).toBeGreaterThanOrEqual(5.5);
      expect(titleRect.left - toggleRect.right).toBeGreaterThanOrEqual(2);
      expect(statusRect.left - titleRect.right).toBeGreaterThanOrEqual(2);

      const toggleCenterY = (toggleRect.top + toggleRect.bottom) / 2;
      const titleCenterY = (titleRect.top + titleRect.bottom) / 2;
      const statusCenterY = (statusRect.top + statusRect.bottom) / 2;
      expect(Math.abs(toggleCenterY - titleCenterY)).toBeLessThanOrEqual(1);
      expect(Math.abs(statusCenterY - titleCenterY)).toBeLessThanOrEqual(1);
      expect(Math.abs(toggleRect.height - titleRect.height)).toBeLessThanOrEqual(1);

      expect(toggleRect.height).toBeGreaterThanOrEqual(28);
      await userEvent.tab();
      await expect.element(toggleButton).toHaveFocus();
      expect(getComputedStyle(toggleEl).boxShadow).not.toBe("none");
      await userEvent.keyboard("{Enter}");
      await expect
        .element(page.getByText("Profiling frame pacing in MessagesTimeline."))
        .toBeVisible();
      await expect
        .element(page.getByRole("listitem", { name: "Eliminate layout thrash: inProgress" }))
        .toBeVisible();
      await expect
        .poll(() => cardEl.getBoundingClientRect().height)
        .toBeGreaterThan(cardRect.height);

      const completed = page.getByText("Capture frame trace", { exact: true }).element();
      expect(completed.getBoundingClientRect().left).toBeCloseTo(titleTextRect.left);
      expect(getComputedStyle(completed).textDecorationLine).toBe("none");
      expect(completed.closest("li")?.textContent).toBe("Capture frame trace");

      await userEvent.keyboard(" ");
      await expect.element(toggleButton).toHaveAttribute("aria-expanded", "false");
      await userEvent.tab();
      await expect.element(titleButton).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(onOpenThread).toHaveBeenCalledWith(workerThreadId);
    } finally {
      await screen.unmount();
    }
  });

  it("distinguishes non-clickable queued cards from clickable thread cards", async () => {
    const screen = await render(
      <div className="w-[480px] bg-background p-4">
        <HubWorkItemCard
          item={makeWorkItem({
            title: "Queued build",
            workerThreadId: null,
            state: "queued",
            queueReason: "Waiting for an available worker slot",
            progress: null,
          })}
          onOpenThread={() => {}}
        />
      </div>,
    );
    try {
      const cardEl = document.querySelector<HTMLElement>(
        'article[aria-label="Work: Queued build"]',
      )!;
      expect(cardEl.dataset.tone).toBe("quiet");
      expect(cardEl.dataset.interactive).toBeUndefined();
      expect(cardEl.querySelector("button")).toBeNull();
      await expect.element(page.getByText("Waiting for an available worker slot")).toBeVisible();
    } finally {
      await screen.unmount();
    }
  });

  it("wraps long titles in narrow containers and keeps status on the first line", async () => {
    const screen = await render(
      <div className="dark w-[260px] bg-background p-2">
        <HubWorkItemCard
          item={makeWorkItem({
            title:
              "Refactor transcript virtualization and eliminate every layout measurement jank frame across long sessions",
            state: "waiting",
          })}
          onOpenThread={() => {}}
        />
      </div>,
    );
    try {
      const cardEl = document.querySelector<HTMLElement>("article")!;
      const titleEl = cardEl.querySelectorAll<HTMLElement>("button")[1]!;
      const titleTextEl = titleEl.querySelector("span")!;
      const statusEl = page.getByText("Waiting on you", { exact: true }).element()
        .parentElement!.parentElement!;

      const cardRect = cardEl.getBoundingClientRect();
      const titleRect = titleEl.getBoundingClientRect();
      const titleTextRect = titleTextEl.getBoundingClientRect();
      const statusRect = statusEl.getBoundingClientRect();

      const lineHeight = Number.parseFloat(getComputedStyle(titleTextEl).lineHeight);
      expect(titleTextRect.height).toBeCloseTo(3 * lineHeight);
      expect(titleTextEl.scrollHeight).toBeGreaterThan(titleTextEl.clientHeight);
      expect(titleTextEl.title).toBe(titleTextEl.textContent);
      expect(statusRect.top).toBeCloseTo(titleRect.top);
      expect(cardEl.scrollWidth).toBe(cardEl.clientWidth);
      expect(titleTextRect.left - titleRect.left).toBeGreaterThanOrEqual(5.5);
      expect(titleRect.right - titleTextRect.right).toBeGreaterThanOrEqual(5.5);
      expect(statusEl.lastElementChild!.getBoundingClientRect().right).toBeLessThanOrEqual(
        cardRect.right - 3,
      );
      expect(statusRect.left).toBeGreaterThanOrEqual(titleRect.right);
    } finally {
      await screen.unmount();
    }
  });
});
