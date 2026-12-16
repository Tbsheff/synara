import "~/index.css";

import { MessageId, ThreadId, type HubWorkItem } from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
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
  it("keeps balanced horizontal padding, vertical alignment, and concentric radii", async () => {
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
      const statusEl = statusLabel.element().parentElement!;

      const cardStyle = getComputedStyle(cardEl);
      const toggleStyle = getComputedStyle(toggleEl);
      const titleStyle = getComputedStyle(titleEl);

      const cardRadius = Number.parseFloat(cardStyle.borderTopLeftRadius);
      const cardPadLeft = Number.parseFloat(cardStyle.paddingLeft);
      const toggleRadius = Number.parseFloat(toggleStyle.borderTopLeftRadius);
      const titleRadius = Number.parseFloat(titleStyle.borderTopLeftRadius);
      expect(Math.abs(cardRadius - cardPadLeft - toggleRadius)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(cardRadius - cardPadLeft - titleRadius)).toBeLessThanOrEqual(0.5);

      const titlePadLeft = Number.parseFloat(titleStyle.paddingLeft);
      const titlePadRight = Number.parseFloat(titleStyle.paddingRight);
      expect(titlePadLeft).toBeGreaterThanOrEqual(8);
      expect(titlePadRight).toBeGreaterThanOrEqual(8);

      const titleRect = titleEl.getBoundingClientRect();
      const titleTextRect = titleTextEl.getBoundingClientRect();
      const toggleRect = toggleEl.getBoundingClientRect();
      const statusRect = statusEl.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();

      expect(titleTextRect.left - titleRect.left).toBeGreaterThanOrEqual(7.5);
      expect(titleRect.left - toggleRect.right).toBeGreaterThanOrEqual(2);
      expect(statusRect.left - titleRect.right).toBeGreaterThanOrEqual(2);

      const toggleCenterY = (toggleRect.top + toggleRect.bottom) / 2;
      const titleCenterY = (titleRect.top + titleRect.bottom) / 2;
      const statusCenterY = (statusRect.top + statusRect.bottom) / 2;
      expect(Math.abs(toggleCenterY - titleCenterY)).toBeLessThanOrEqual(1);
      expect(Math.abs(statusCenterY - titleCenterY)).toBeLessThanOrEqual(1);
      expect(Math.abs(toggleRect.height - titleRect.height)).toBeLessThanOrEqual(1);

      await toggleButton.click();
      await expect
        .element(page.getByText("Profiling frame pacing in MessagesTimeline."))
        .toBeVisible();
      await expect
        .element(page.getByRole("listitem", { name: "Eliminate layout thrash: inProgress" }))
        .toBeVisible();
      expect(cardEl.getBoundingClientRect().height).toBeGreaterThan(cardRect.height);

      await titleButton.click();
      expect(onOpenThread).toHaveBeenCalledWith(workerThreadId);
    } finally {
      await screen.unmount();
    }
  });

  it("truncates long titles cleanly in narrow containers without clipping status", async () => {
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
      const statusEl = page.getByText("Waiting on you", { exact: true }).element().parentElement!;

      const cardRect = cardEl.getBoundingClientRect();
      const titleRect = titleEl.getBoundingClientRect();
      const titleTextRect = titleTextEl.getBoundingClientRect();
      const statusRect = statusEl.getBoundingClientRect();

      expect(titleTextEl.scrollWidth).toBeGreaterThan(titleTextEl.clientWidth);
      expect(titleTextRect.left - titleRect.left).toBeGreaterThanOrEqual(7.5);
      expect(titleRect.right - titleTextRect.right).toBeGreaterThanOrEqual(7.5);
      expect(statusRect.right).toBeLessThanOrEqual(cardRect.right - 3);
      expect(statusRect.left).toBeGreaterThanOrEqual(titleRect.right);
    } finally {
      await screen.unmount();
    }
  });
});
