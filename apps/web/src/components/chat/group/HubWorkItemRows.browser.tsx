import "~/index.css";

import { MessageId, ThreadId, type HubWorkItem } from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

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
  it("groups several threads, keeps what needs the user visible when closed, and works by keyboard", async () => {
    const onOpenThread = vi.fn();
    const items = [item("a", { state: "waiting" }), item("b", { state: "working" }), item("c")];
    const screen = await render(
      <div className="w-[280px] bg-background p-2">
        <HubWorkItemRows items={items} onOpenThread={onOpenThread} />
      </div>,
    );
    const group = page.getByRole("button", { name: /3 threads/ });
    await expect.element(group).toHaveAttribute("aria-expanded", "true");
    await userEvent.tab();
    await expect.element(group).toHaveFocus();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith("worker-a");

    await group.click();
    await expect.element(group).toHaveAttribute("aria-expanded", "false");
    await expect.element(group).toHaveTextContent("1 waiting on you");
    const container = screen.container.firstElementChild!;
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
  });

  it("starts closed when every thread has settled, and stays open when the last one settles", async () => {
    const settled = await render(<HubWorkItemRows items={[item("a"), item("b")]} />);
    const group = page.getByRole("button", { name: /2 threads/ });
    await expect.element(group).toHaveAttribute("aria-expanded", "false");
    await settled.unmount();

    const live = await render(
      <HubWorkItemRows items={[item("a"), item("b", { state: "working" })]} />,
    );
    await expect.element(group).toHaveAttribute("aria-expanded", "true");
    await live.rerender(<HubWorkItemRows items={[item("a"), item("b")]} />);
    await expect.element(group).toHaveAttribute("aria-expanded", "true");
  });
});
