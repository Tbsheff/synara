import "~/index.css";

import type { HubMessage } from "@synara/contracts";
import { ProjectId, ThreadId } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { page, userEvent } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { useStore } from "../../../store";
import { makeActivity, makeState, makeThread } from "../../../storeTestFixtures";

const api = vi.hoisted(() => ({
  hubMessaging: {
    listPending: vi.fn(),
    resolve: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
  },
}));
vi.mock("~/nativeApi", () => ({ ensureNativeApi: () => api, readNativeApi: () => api }));
import { HubMessageApproval } from "./HubMessageApproval";
import { HubMessagingSetting } from "./HubMessagingSetting";

const threadId = ThreadId.makeUnsafe("coordinator");
const projectId = ProjectId.makeUnsafe("payments");
const text = `The v2 endpoint is live.\n\n${"Update every page that names v1. ".repeat(20)}Last line.`;
const message: HubMessage = {
  id: "hubmsg-1",
  sourceProjectId: projectId,
  sourceHubName: "Payments API",
  targetProjectId: ProjectId.makeUnsafe("docs"),
  targetHubName: "Docs site",
  text,
  replyToId: null,
  status: "pending",
  askReason: "first",
  failure: null,
  createdAt: "2026-12-24T10:00:00.000Z",
};

const withQueries = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const card = () => withQueries(<HubMessageApproval projectId={projectId} threadId={threadId} />);

beforeEach(() => {
  api.hubMessaging.listPending.mockReset().mockResolvedValue({ messages: [message] });
  api.hubMessaging.resolve.mockReset().mockResolvedValue({ ...message, status: "approved" });
  api.hubMessaging.getSettings.mockReset().mockResolvedValue({ projectId, enabled: true });
  api.hubMessaging.updateSettings
    .mockReset()
    .mockImplementation(async (input: { enabled: boolean }) => ({ projectId, ...input }));
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState(makeState(makeThread({ id: threadId, projectId })));
});

describe("HubMessageApproval", () => {
  it.each([
    ["Allow once", "allow-once"],
    ["Always allow", "always-allow"],
    ["Deny", "deny"],
  ])("shows the exact text and sends %s only after a click", async (label, decision) => {
    await render(card());
    const region = page.getByRole("region", { name: "Message text" });
    await expect.element(region).toBeInTheDocument();
    expect(region.element().textContent).toBe(text);
    await expect.element(page.getByText("Send this message to Docs site?")).toBeInTheDocument();
    expect(api.hubMessaging.resolve).not.toHaveBeenCalled();

    await page.getByRole("button", { name: new RegExp(label) }).click();
    expect(api.hubMessaging.resolve.mock.calls).toEqual([[{ messageId: "hubmsg-1", decision }]]);
    await expect.element(region).not.toBeInTheDocument();
  });

  it("answers a number key only from inside the card, and only once", async () => {
    api.hubMessaging.resolve.mockReturnValue(new Promise(() => undefined));
    await render(card());
    const region = page.getByRole("region", { name: "Message text" });
    await expect.element(region).toBeInTheDocument();
    await userEvent.keyboard("1");
    expect(api.hubMessaging.resolve).not.toHaveBeenCalled();

    (page.getByRole("button", { name: /Allow once/ }).element() as HTMLElement).focus();
    await userEvent.keyboard("31");
    expect(api.hubMessaging.resolve.mock.calls).toEqual([
      [{ messageId: "hubmsg-1", decision: "deny" }],
    ]);
  });

  it("stays answerable after a failed answer", async () => {
    api.hubMessaging.resolve.mockRejectedValueOnce(new Error("Connection lost"));
    await render(card());
    const allowOnce = page.getByRole("button", { name: /Allow once/ });
    await allowOnce.click();
    await expect.element(allowOnce).toBeEnabled();
    await allowOnce.click();
    await expect.element(allowOnce).not.toBeInTheDocument();
  });

  it("shows a new message when the chat reports one, and explains the loop limit", async () => {
    api.hubMessaging.listPending.mockResolvedValueOnce({ messages: [] });
    await render(card());
    await vi.waitFor(() => expect(api.hubMessaging.listPending).toHaveBeenCalledTimes(1));
    await expect.element(page.getByRole("region")).not.toBeInTheDocument();

    api.hubMessaging.listPending.mockResolvedValue({
      messages: [{ ...message, askReason: "loop-limit" }],
    });
    useStore.setState(
      makeState(
        makeThread({
          id: threadId,
          projectId,
          activities: [makeActivity({ kind: "synara.hub-message", payload: {} })],
        }),
      ),
    );
    await expect
      .element(page.getByText("These hubs have exchanged 6 messages without you."))
      .toBeInTheDocument();
  });
});

describe("HubMessagingSetting", () => {
  it("is on by default, saves the switch, and is absent before the hub exists", async () => {
    const cwd = "/tmp/hubs/payments";
    const setting = () => withQueries(<HubMessagingSetting projectCwd={cwd} />);
    const screen = await render(setting());
    const toggle = page.getByRole("switch", {
      name: "Let this hub and other hubs message each other",
    });
    await expect.element(toggle).not.toBeInTheDocument();

    useStore.setState((state) => ({
      projects: state.projects.map((project) => ({
        ...project,
        id: projectId,
        kind: "group" as const,
        cwd,
      })),
    }));
    await screen.rerender(setting());
    await expect.element(toggle).toBeChecked();
    await toggle.click();
    await expect.element(toggle).not.toBeChecked();
    expect(api.hubMessaging.updateSettings.mock.calls).toEqual([[{ projectId, enabled: false }]]);
  });
});
