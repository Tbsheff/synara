import "../index.css";

import { ProjectId, ThreadId, type ProjectAgentSummary } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

const harness = vi.hoisted(() => ({
  listSummaries: vi.fn(),
  unarchiveGroup: vi.fn(),
  archiveGroup: vi.fn(),
  deleteGroup: vi.fn(),
}));

const api = {
  projectAgent: {
    listSummaries: harness.listSummaries,
    unarchiveGroup: harness.unarchiveGroup,
    archiveGroup: harness.archiveGroup,
    deleteGroup: harness.deleteGroup,
    onEvent: () => () => {},
  },
  server: { getConfig: () => new Promise(() => {}) },
  automation: { onEvent: () => () => {} },
};

vi.mock("../nativeApi", () => ({
  readNativeApi: () => api,
  ensureNativeApi: () => api,
  readNativeApiServerCapability: () => false,
  onNativeApiServerCapabilitiesChange: () => () => {},
}));

import { useStore } from "../store";
import type { SidebarThreadSummary } from "../types";
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import { HubsPage } from "./HubsPage";
import type { HubsPageProject } from "./HubsPage.logic";
import { SidebarProvider } from "./ui/sidebar";
import { ToastProvider } from "./ui/toast";

const hub = (id: string, name: string): HubsPageProject => ({
  id: ProjectId.makeUnsafe(id),
  name,
  cwd: `/Users/tester/Groups/${id}`,
  defaultModelSelection: null,
});
const HUBS = [hub("atlas", "Atlas"), hub("beacon", "Beacon"), hub("comet", "Comet")];

const summary = (id: string, extra: Partial<ProjectAgentSummary> = {}): ProjectAgentSummary => ({
  projectId: ProjectId.makeUnsafe(id),
  configured: true,
  coordinatorName: id,
  coordinatorThreadId: ThreadId.makeUnsafe(`${id}-coordinator`),
  coordinatorIcon: null,
  coordinatorColor: null,
  coordinatorStatus: "idle",
  revision: 1,
  pausedAt: null,
  archivedAt: null,
  memberThreadIds: [],
  ...extra,
});

const WAITING_ID = ThreadId.makeUnsafe("beacon-worker");

beforeEach(() => {
  useStore.setState(useStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  useStore.setState({
    sidebarThreadSummaryById: {
      [WAITING_ID]: {
        id: WAITING_ID,
        projectId: ProjectId.makeUnsafe("web-shop"),
        title: "Update the login page",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        archivedAt: null,
        hasPendingApprovals: true,
        hasPendingUserInput: false,
        session: null,
        latestTurn: null,
      } as unknown as SidebarThreadSummary,
    },
  });
  for (const mock of Object.values(harness)) mock.mockReset();
  harness.listSummaries.mockResolvedValue({
    summaries: [
      summary("atlas"),
      summary("beacon", { memberThreadIds: [WAITING_ID] }),
      summary("comet", { archivedAt: "2026-01-02T00:00:00.000Z" }),
    ],
  });
  return () => {
    useStore.setState(useStore.getInitialState(), true);
    useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  };
});

async function mount() {
  const rootRoute = createRootRoute();
  const hubsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/hubs",
    component: () => (
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <SidebarProvider>
            <HubsPage hubs={HUBS} modelSelection={{ provider: "codex", model: "gpt-5-codex" }} />
          </SidebarProvider>
        </ToastProvider>
      </QueryClientProvider>
    ),
  });
  const threadRoute = createRoute({ getParentRoute: () => rootRoute, path: "/$threadId" });
  const router = createRouter({
    routeTree: rootRoute.addChildren([hubsRoute, threadRoute]),
    history: createMemoryHistory({ initialEntries: ["/hubs"] }),
  });
  await render(<RouterProvider router={router} />);
  return router;
}
const hubLink = (name: string) => page.getByRole("link", { name, exact: true });
const hubNames = () =>
  [...document.querySelectorAll('ul[aria-label="Hubs"] > li a')].map((link) => link.textContent);

it("lists hubs that wait on the user first, searches them and opens the waiting thread", async () => {
  const router = await mount();
  await expect.element(page.getByText("1 thread waiting on you")).toBeVisible();
  await expect.element(hubLink("Atlas")).toBeVisible();
  expect(hubNames()).toEqual(["Beacon", "Atlas"]);

  await page.getByRole("button", { name: "Search hubs" }).click();
  await page.getByRole("searchbox", { name: "Search hubs" }).fill("LOGIN");
  await expect.element(hubLink("Atlas")).not.toBeInTheDocument();
  await expect.element(hubLink("Beacon")).toBeVisible();
  await page.getByRole("searchbox").fill("nothing like this");
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent("No hubs matching “nothing like this”");

  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: /Update the login page/ }).click();
  await expect.poll(() => router.state.location.pathname).toBe(`/${WAITING_ID}`);
});

it("clears the search, then closes it, with Escape and moves to the results with Down Arrow", async () => {
  await mount();
  await page.getByRole("button", { name: "Search hubs" }).click();
  const field = page.getByRole("searchbox", { name: "Search hubs" });
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard("atl{ArrowDown}");
  await expect.element(hubLink("Atlas")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(field).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("button", { name: "Search hubs" })).toHaveFocus();
});

it("runs a card menu letter once, and not from the folder submenu", async () => {
  harness.archiveGroup.mockRejectedValue(new Error("The server is busy."));
  await mount();
  const more = page.getByRole("button", { name: "More options for Atlas" });
  await more.click();
  await page.getByRole("menuitem", { name: "Hub folder" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Copy path" })).toBeVisible();
  page.getByRole("menuitem", { name: "Copy path" }).element().focus();
  await userEvent.keyboard("a");
  expect(harness.archiveGroup).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await more.click();
  await expect.poll(() => document.activeElement?.closest('[role="menu"]')).not.toBeNull();
  await userEvent.keyboard("a");
  await vi.waitFor(() => expect(harness.archiveGroup).toHaveBeenCalledOnce());
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
});

it("unarchives a hub, and offers a retry when that fails", async () => {
  harness.unarchiveGroup.mockRejectedValueOnce(new Error("The server is busy."));
  harness.unarchiveGroup.mockImplementationOnce(async ({ projectId }) => ({
    projectId,
    config: {
      projectId,
      coordinatorThreadId: ThreadId.makeUnsafe("comet-coordinator"),
      coordinatorName: "comet",
      revision: 2,
      archivedAt: null,
    },
    linkedProjectIds: [],
    coordinatorStatus: "idle",
  }));
  await mount();
  await expect.element(hubLink("Atlas")).toBeVisible();
  await expect.element(page.getByText("Comet")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Sort hubs" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Show archived" }).click();
  await expect.element(page.getByText("Comet")).toBeVisible();
  await expect.element(hubLink("Comet")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Unarchive Comet" }).click();
  await expect.element(page.getByText("The server is busy.")).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.element(hubLink("Comet")).toBeVisible();
});

it("deletes a hub only after its exact name is typed", async () => {
  harness.deleteGroup.mockResolvedValue({
    libraryLeftOnDiskPath: null,
    workspaceLeftOnDiskPath: null,
  });
  await mount();
  await page.getByRole("button", { name: "More options for Atlas" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByRole("button", { name: "Delete hub", exact: true });
  await page.getByRole("textbox", { name: "Type the hub name" }).fill("atlas");
  await expect.element(confirm).toBeDisabled();
  await page.getByRole("textbox", { name: "Type the hub name" }).fill("Atlas");
  await confirm.click();
  await vi.waitFor(() =>
    expect(harness.deleteGroup).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ projectId: "atlas", confirmName: "Atlas" }),
    ),
  );
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
});
