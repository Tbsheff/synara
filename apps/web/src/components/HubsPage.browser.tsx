import "../index.css";

import { ProjectId, ThreadId, type ProjectAgentSummary } from "@synara/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

const harness = vi.hoisted(() => ({
  listSummaries: vi.fn(),
  unarchiveGroup: vi.fn(),
  deleteGroup: vi.fn(),
}));

const api = {
  projectAgent: {
    listSummaries: harness.listSummaries,
    unarchiveGroup: harness.unarchiveGroup,
    deleteGroup: harness.deleteGroup,
    onEvent: () => () => {},
  },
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
      <ToastProvider>
        <SidebarProvider>
          <HubsPage hubs={HUBS} modelSelection={{ provider: "codex", model: "gpt-5-codex" }} />
        </SidebarProvider>
      </ToastProvider>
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
const openButton = (name: string) => page.getByRole("button", { name: `Open ${name}` });

it("lists hubs that wait on the user first, searches them and opens the waiting thread", async () => {
  const router = await mount();
  await expect.element(page.getByText("1 thread waiting on you")).toBeVisible();
  await expect.element(openButton("Atlas")).toBeVisible();
  expect(
    [...document.querySelectorAll('button[aria-label^="Open "]')].map((button) =>
      button.getAttribute("aria-label"),
    ),
  ).toEqual(["Open Beacon", "Open Atlas"]);

  await page.getByRole("searchbox", { name: "Search hubs…" }).fill("LOGIN");
  await expect.element(openButton("Atlas")).not.toBeInTheDocument();
  await expect.element(openButton("Beacon")).toBeVisible();
  await page.getByRole("searchbox").fill("nothing like this");
  await expect.element(page.getByText("No hubs match your search.")).toBeVisible();

  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: /Update the login page/ }).click();
  await expect.poll(() => router.state.location.pathname).toBe(`/${WAITING_ID}`);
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
  await expect.element(openButton("Atlas")).toBeVisible();
  await expect.element(openButton("Comet")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect.element(openButton("Comet")).toBeDisabled();
  await page.getByRole("button", { name: "Unarchive Comet" }).click();
  await expect.element(page.getByText("The server is busy.")).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();

  await expect.element(page.getByText("No archived hubs.")).toBeVisible();
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect.element(openButton("Comet")).toBeEnabled();
});

it("deletes a hub only after its exact name is typed", async () => {
  harness.deleteGroup.mockResolvedValue({
    libraryLeftOnDiskPath: null,
    workspaceLeftOnDiskPath: null,
  });
  await mount();
  await page.getByRole("button", { name: "Actions for Atlas" }).click();
  await page.getByRole("menuitem", { name: "Delete hub…" }).click();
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
