import "~/index.css";

import { MessageId, ThreadId, type HubWorkItem } from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useStore } from "~/store";
import type { SidebarThreadSummary } from "~/types";

import { HubWorkItemRows } from "./HubWorkItemRows";

function item(id: string, overrides: Partial<HubWorkItem> = {}): HubWorkItem {
  return {
    id,
    sourceThreadId: ThreadId.makeUnsafe("coordinator"),
    sourceMessageId: MessageId.makeUnsafe("request"),
    title: `Task ${id}`,
    workerThreadId: ThreadId.makeUnsafe(`worker-${id}`),
    state: "completed",
    queueReason: null,
    resultSummary: null,
    progress: null,
    revision: 0,
    createdAt: "2026-10-02T12:00:00.000Z",
    updatedAt: "2026-10-02T12:00:00.000Z",
    ...overrides,
  };
}

describe("HubWorkItemRows", () => {
  it("keeps what needs the user visible when closed, and opens a thread from the menu by keyboard", async () => {
    const onOpenThread = vi.fn();
    const items = [
      item("a", { state: "waiting" }),
      item("b", { state: "failed" }),
      item("c", { workerThreadId: null, state: "queued", queueReason: "Waiting for a free slot" }),
    ];
    const screen = await render(
      <div className="w-[320px] bg-background p-2">
        <HubWorkItemRows items={items} placement="below" onOpenThread={onOpenThread} />
      </div>,
    );
    const trigger = page.getByRole("button", { name: /3 threads/ });
    await expect.element(trigger).toHaveTextContent("1 waiting on you");
    await expect.element(trigger).toHaveTextContent("1 failed");
    const container = screen.container.firstElementChild!;
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);

    await userEvent.tab();
    await expect.element(trigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const queued = page.getByRole("menuitem", { name: /Task c/ });
    await expect.element(queued).toHaveTextContent("Waiting for a free slot");
    await expect.element(queued).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByRole("menuitem", { name: /Task a/ })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith("worker-b");
    await expect.element(queued).not.toBeInTheDocument();
  });

  it("opens the only thread from its line and tells how many steps are done", async () => {
    const onOpenThread = vi.fn();
    const progress = {
      revision: 1,
      steps: [
        { id: "1", text: "Read the plan", status: "completed" as const },
        { id: "2", text: "Fix the page", status: "inProgress" as const },
      ],
    };
    await render(
      <HubWorkItemRows
        items={[item("a", { state: "working", progress })]}
        placement="below"
        onOpenThread={onOpenThread}
      />,
    );
    const line = page.getByRole("button", { name: /Task a/ });
    await expect.element(line).toHaveTextContent("Step 2 of 2: Fix the page");
    await line.click();
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith("worker-a");
  });

  it("calls a finished thread resolved once its pull request is closed, as the thread list does", async () => {
    const id = ThreadId.makeUnsafe("worker-a");
    const summary = {
      id,
      title: "Task a",
      archivedAt: null,
      session: null,
      latestTurn: null,
      createdAt: "2026-10-02T12:00:00.000Z",
      lastKnownPr: { number: 7, state: "closed", url: "https://github.com/acme/web/pull/7" },
    } as unknown as SidebarThreadSummary;
    useStore.setState({ sidebarThreadSummaryById: { [id]: summary } });
    try {
      const line = page.getByRole("button", { name: /Task a/ });
      const screen = await render(
        <HubWorkItemRows items={[item("a")]} placement="above" onOpenThread={() => {}} />,
      );
      await expect.element(line).toHaveTextContent("Resolved");
      await screen.rerender(
        <HubWorkItemRows
          items={[item("a", { state: "working" })]}
          placement="above"
          onOpenThread={() => {}}
        />,
      );
      await expect.element(line).toHaveTextContent("Working");
      await expect.element(line).not.toHaveTextContent("Resolved");
    } finally {
      useStore.setState({ sidebarThreadSummaryById: {} });
    }
  });
});
