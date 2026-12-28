import "../../index.css";

import {
  ORCHESTRATION_WS_METHODS,
  WS_METHODS,
  type ClientOrchestrationCommand,
  type ProjectAgentConfig,
  type ProjectAgentConfigureInput,
  type ProjectAgentOverview,
} from "@synara/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { useOpenThreadTabsStore } from "../../openThreadTabsStore";
import {
  closeHubChat,
  COORDINATOR_ID,
  createHubServer,
  HUB_ID,
  hubMessage,
  hubServerWorker,
  loadHubChatCode,
  openHubChat,
  resetHubClient,
  WORKER_ID,
  workerQuestionThread,
} from "../../test/hubChatHarness";
import { useStore } from "../../store";
import "../ChatView";

function recordingServer() {
  const inner = createHubServer({
    messages: [hubMessage("m1", "user", "Plan the launch.")],
    worker: workerQuestionThread(),
  });
  const saved: ProjectAgentConfigureInput[] = [];
  const titles: string[] = [];
  let changes: Partial<ProjectAgentConfig> = {};
  const overview = () => {
    const current = inner.resolve(WS_METHODS.projectAgentGetOverview, {}) as ProjectAgentOverview;
    return {
      ...current,
      config: { ...current.config, ...changes, revision: saved.length + 1 },
    };
  };
  const server: typeof inner = {
    ...inner,
    resolve: (tag, body) => {
      if (tag === WS_METHODS.projectAgentGetOverview) return overview();
      if (tag === WS_METHODS.projectAgentConfigure) {
        const input = body as unknown as ProjectAgentConfigureInput;
        saved.push(input);
        changes = {
          ...changes,
          ...(input.coordinatorIcon ? { coordinatorIcon: input.coordinatorIcon } : {}),
          ...(input.coordinatorColor ? { coordinatorColor: input.coordinatorColor } : {}),
        };
        return overview();
      }
      if (tag === ORCHESTRATION_WS_METHODS.dispatchCommand) {
        const command = body as unknown as ClientOrchestrationCommand;
        if (command.type === "project.meta.update" && command.title) titles.push(command.title);
      }
      return inner.resolve(tag, body);
    },
  };
  return { server, saved, titles };
}

const title = (name: string) => page.getByRole("heading", { name }).getByRole("button");

describe("HubHeader", () => {
  beforeAll(async () => {
    await hubServerWorker.start({ onUnhandledRequest: "bypass", quiet: true });
    await loadHubChatCode();
  }, 60_000);
  afterAll(() => hubServerWorker.stop());
  beforeEach(async () => {
    await resetHubClient();
    useOpenThreadTabsStore.setState(useOpenThreadTabsStore.getInitialState(), true);
  });
  afterEach(async () => {
    useStore.getState().renameProjectLocally(HUB_ID, null);
    await closeHubChat();
  });

  it("renames the hub in place from the title and from the menu, and Escape saves nothing", async () => {
    const { server, titles } = recordingServer();
    await openHubChat(server);

    await userEvent.click(title("Website hub"));
    const field = page.getByRole("textbox", { name: "Hub name" });
    await expect.element(field).toHaveFocus();
    await userEvent.fill(field, "Discarded");
    await userEvent.keyboard("{Escape}");
    await expect.element(title("Website hub")).toHaveFocus();
    expect(titles).toEqual([]);

    await userEvent.click(page.getByRole("button", { name: "More options" }));
    await userEvent.keyboard("r");
    await expect.element(field).toHaveFocus();
    await userEvent.keyboard("Launch{Enter}");
    await expect.element(title("Launch")).toBeVisible();
    await vi.waitFor(() => expect(titles).toEqual(["Launch"]));
  });

  it("saves the picked icon and color as the hub's own settings", async () => {
    const { server, saved } = recordingServer();
    await openHubChat(server);

    await userEvent.click(page.getByRole("button", { name: "Customize hub icon and color" }));
    await userEvent.keyboard("weather");
    await userEvent.click(page.getByRole("radio", { name: "Cloud" }));
    await userEvent.click(page.getByRole("radio", { name: "Violet" }));
    await vi.waitFor(() =>
      expect(saved.at(-1)).toMatchObject({ coordinatorIcon: "cloud", coordinatorColor: "violet" }),
    );
    await expect.element(page.getByRole("radio", { name: "Violet" })).toBeChecked();
  });

  it("keeps the tab strip and the hub menu while another thread is open in a tab", async () => {
    useOpenThreadTabsStore.setState({ threadIds: [COORDINATOR_ID, WORKER_ID] });
    await openHubChat(recordingServer().server);

    const tabs = page.getByRole("navigation", { name: "Open threads" });
    await expect.element(tabs).toBeVisible();
    await expect.element(page.getByRole("button", { name: "More options" })).toBeVisible();

    await userEvent.dblClick(tabs.getByText("Website hub"));
    await expect.element(page.getByRole("dialog", { name: "Rename hub" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(tabs.getByRole("button", { name: /^Close / }).last());
    await expect.element(tabs).not.toBeInTheDocument();
    await expect.element(title("Website hub")).toBeVisible();
  });
});
