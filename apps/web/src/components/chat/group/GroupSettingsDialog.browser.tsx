import "~/index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  DEFAULT_HUB_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ThreadId,
} from "@synara/contracts";
import type {
  HubSettings,
  HubUsageResult,
  ProjectAgentConfigureInput,
  ProjectAgentOverview,
  ProjectDocumentHead,
  ServerSettings,
  ServerSettingsPatch,
} from "@synara/contracts";
import { page, userEvent } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

const PROJECT_ID = ProjectId.makeUnsafe("project-group-1");
const LINKED_ID = ProjectId.makeUnsafe("project-linked");
const CANDIDATE_ID = ProjectId.makeUnsafe("project-candidate");

const api = vi.hoisted(() => {
  const readDocumentResult = {
    head: {
      projectId: "project-group-1",
      logicalPath: "instructions.md",
      revision: 1,
      contentHash: "h",
      diskHash: "h",
      conflictPending: false,
      updatedAt: "2026-09-01T00:00:00.000Z",
    },
    document: {
      logicalPath: "instructions.md",
      content: "Be nice.",
      revision: 1,
    },
    history: [],
  };
  return {
    projectAgent: {
      getOverview: vi.fn(),
      listTasks: vi.fn(async () => ({ tasks: [] })),
      listActivity: vi.fn(async () => ({ activity: [], nextCursor: null })),
      listDocuments: vi.fn(async () => ({ documents: [] as ProjectDocumentHead[] })),
      forget: vi.fn(),
      getUsage: vi.fn(),
      listThreadIndex: vi.fn(async () => ({ threads: [] as Array<{ threadId: string }> })),
      subscribe: vi.fn(async () => undefined),
      unsubscribe: vi.fn(async () => undefined),
      onEvent: vi.fn(() => () => undefined),
      configure: vi.fn(),
      readDocument: vi.fn(async () => readDocumentResult),
      writeDocument: vi.fn(async (input: { logicalPath: string; content: string }) => ({
        logicalPath: input.logicalPath,
        content: input.content,
        revision: 2,
      })),
      linkProject: vi.fn(),
      unlinkProject: vi.fn(),
      pauseGroup: vi.fn(),
      resumeGroup: vi.fn(),
      restartCoordinator: vi.fn(),
      archiveGroup: vi.fn(),
      deleteGroup: vi.fn(async () => ({
        deletedProjectId: "project-group-1",
        libraryLeftOnDiskPath: null,
        workspaceLeftOnDiskPath: null,
      })),
    },
    orchestration: { dispatchCommand: vi.fn(async () => ({ sequence: 1 })) },
    server: {
      getConfig: vi.fn(async () => ({ cwd: "/srv" })),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
    provider: { listModels: vi.fn(async () => ({ models: [], source: "disabled" })) },
  };
});

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => api,
  ensureNativeApi: () => api,
  onNativeApiServerCapabilitiesChange: () => () => undefined,
  readNativeApiServerCapability: () => true,
}));

vi.mock("~/components/PluginLibrary", () => ({
  PluginLibrary: () => <div data-testid="plugin-library-stub">PluginLibrary stub</div>,
}));

import { appHistory } from "~/appNavigation";
import { makeProject } from "~/storeTestFixtures";
import { toastManager } from "~/components/ui/toast";
import { useStore } from "~/store";

import { GroupSettingsDialog } from "./GroupSettingsDialog";

function overview(overrides: Partial<ProjectAgentOverview> = {}): ProjectAgentOverview {
  return {
    projectId: PROJECT_ID,
    configured: true,
    config: {
      projectId: PROJECT_ID,
      coordinatorThreadId: ThreadId.makeUnsafe("thread-1"),
      coordinatorName: "alpha Coordinator",
      coordinatorModelSelection: { provider: "codex", model: "gpt-5-codex" },
      limits: {
        maxConcurrentWorkers: 4,
        maxNewWorkersPerTurn: 2,
        maxWorkerCreationsPerGoal: 16,
        maxAutomaticContinuationsPerGoal: 8,
        maxRepairRoundsPerTask: 2,
      },
      captureEnabled: true,
      enabled: true,
      automationId: null,
      revision: 4,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      disabledAt: null,
      goal: "ship it",
      icon: "🐝",
      autoMemoryEnabled: true,
    },
    goal: null,
    digest: null,
    linkedProjectIds: [],
    blockers: [],
    recentOutcomes: [],
    coordinatorStatus: "idle",
    ...overrides,
  } as ProjectAgentOverview;
}

function renderDialog(props: Partial<Parameters<typeof GroupSettingsDialog>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GroupSettingsDialog
        open
        mode="edit"
        projectId={PROJECT_ID}
        projectName="alpha"
        workspacePath="/tmp/group"
        defaultModelSelection={{ provider: "codex", model: "gpt-5-codex" }}
        onOpenChange={vi.fn()}
        {...props}
      />
    </QueryClientProvider>,
  );
}

let hub: ProjectAgentOverview;
let settings: ServerSettings;

type HubConfig = NonNullable<ProjectAgentOverview["config"]>;

function changeHubElsewhere(changes: Partial<HubConfig>) {
  hub = overview({ config: { ...hub.config!, ...changes, revision: hub.config!.revision + 1 } });
}

function saveHub(input: ProjectAgentConfigureInput): ProjectAgentOverview {
  if (input.expectedRevision !== undefined && input.expectedRevision !== hub.config?.revision) {
    throw new Error("The hub changed since it was read.");
  }
  changeHubElsewhere({
    goal: input.goal ?? "",
    autoMemoryEnabled: input.autoMemoryEnabled ?? true,
    limits: { ...hub.config!.limits, ...input.limits },
    ...(input.coordinatorIcon === undefined ? {} : { coordinatorIcon: input.coordinatorIcon }),
    ...(input.coordinatorColor === undefined ? {} : { coordinatorColor: input.coordinatorColor }),
  } as Partial<HubConfig>);
  return hub;
}

function saveServerSettings(patch: ServerSettingsPatch): ServerSettings {
  const hubs: Record<string, HubSettings> = { ...settings.hubs };
  for (const [hubId, hubPatch] of Object.entries(patch.hubs ?? {})) {
    const saved = hubs[hubId] ?? DEFAULT_HUB_SETTINGS;
    hubs[hubId] = {
      ...saved,
      ...hubPatch,
      notifications: { ...saved.notifications, ...hubPatch.notifications },
    } as HubSettings;
  }
  settings = { ...settings, hubs };
  return settings;
}

function lastConfigure(): ProjectAgentConfigureInput {
  return api.projectAgent.configure.mock.lastCall?.[0] as ProjectAgentConfigureInput;
}

async function openSection(name: string) {
  await page
    .getByRole("navigation", { name: "Hub settings sections" })
    .getByRole("button", { name })
    .click();
}

const saveChanges = () => page.getByRole("button", { name: "Save changes", exact: true });
const discard = () => page.getByRole("button", { name: "Discard", exact: true });

beforeEach(() => {
  vi.clearAllMocks();
  hub = overview();
  settings = { ...DEFAULT_SERVER_SETTINGS, autoResumeAfterUsageLimits: true };
  api.projectAgent.getOverview.mockImplementation(async () => hub);
  api.projectAgent.configure.mockImplementation(async (input: ProjectAgentConfigureInput) =>
    saveHub(input),
  );
  api.projectAgent.listDocuments.mockResolvedValue({ documents: [] });
  api.projectAgent.listThreadIndex.mockResolvedValue({ threads: [] });
  api.projectAgent.forget.mockResolvedValue({});
  api.projectAgent.getUsage.mockResolvedValue({ projectId: PROJECT_ID, threads: [] });
  api.server.getSettings.mockImplementation(async () => settings);
  api.server.updateSettings.mockImplementation(async (patch: ServerSettingsPatch) =>
    saveServerSettings(patch),
  );
  useStore.setState(useStore.getInitialState(), true);
});

describe("GroupSettingsDialog", () => {
  it("shows each section with its own settings", async () => {
    await renderDialog();
    await expect.element(page.getByLabelText("Hub name")).toBeInTheDocument();
    await expect.element(page.getByRole("textbox", { name: "Instructions" })).toBeInTheDocument();
    expect(page.getByRole("button", { name: "Pause", exact: true }).elements()).toHaveLength(0);

    await openSection("Memory");
    await expect.element(page.getByLabelText("Initial goal")).toHaveValue("ship it");

    await openSection("Environment");
    await expect
      .element(page.getByRole("heading", { name: "Linked repositories" }))
      .toBeInTheDocument();

    await openSection("Plugins");
    await expect.element(page.getByTestId("plugin-library-stub")).toBeInTheDocument();

    await openSection("Advanced");
    await expect
      .element(page.getByRole("button", { name: "Pause", exact: true }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Restart", exact: true }))
      .toBeInTheDocument();
  });

  it("opens at initialSection when provided", async () => {
    await renderDialog({ initialSection: "memory" });
    await expect.element(page.getByLabelText("Initial goal")).toBeInTheDocument();
  });

  it("saves a choice as soon as it is made", async () => {
    await renderDialog();
    await page.getByRole("combobox", { name: "Parallel threads" }).click();
    await page.getByRole("option", { name: "3", exact: true }).click();

    await vi.waitFor(() => expect(hub.config?.limits.maxConcurrentWorkers).toBe(3));
    expect(lastConfigure()).toMatchObject({
      projectId: PROJECT_ID,
      goal: "ship it",
      expectedRevision: 4,
      captureEnabled: true,
      autoMemoryEnabled: true,
      coordinatorModelSelection: { provider: "codex", model: "gpt-5-codex" },
      workerRouting: { environment: "local" },
    });
    expect(saveChanges().elements()).toHaveLength(0);
    expect(api.orchestration.dispatchCommand).not.toHaveBeenCalled();
  });

  it("turns memory notes off without saving the goal that is still being typed", async () => {
    await renderDialog({ initialSection: "memory" });
    await page.getByLabelText("Initial goal").fill("half a sen");
    await expect.element(saveChanges()).toBeVisible();
    api.projectAgent.configure.mockClear();

    const goal = page.getByLabelText("Initial goal").element() as HTMLTextAreaElement;
    expect(document.activeElement).toBe(goal);
    document
      .querySelector<HTMLElement>('[role="switch"][aria-label="Include extra thread notes"]')!
      .click();

    await vi.waitFor(() => expect(hub.config?.autoMemoryEnabled).toBe(false));
    expect(hub.config?.goal).toBe("ship it");
    expect(goal.value).toBe("half a sen");
  });

  it("shows Save changes and Discard only while a text is edited", async () => {
    await renderDialog({ initialSection: "memory" });
    const goal = page.getByLabelText("Initial goal");
    await expect.element(goal).toHaveValue("ship it");
    expect(saveChanges().elements()).toHaveLength(0);

    await goal.fill("grow the library");
    await saveChanges().click();
    await vi.waitFor(() => expect(hub.config?.goal).toBe("grow the library"));
    await vi.waitFor(() => expect(saveChanges().elements()).toHaveLength(0));
    expect(api.projectAgent.configure).toHaveBeenCalledOnce();
    await expect.element(goal).toHaveValue("grow the library");
  });

  it("discards an edit without saving it", async () => {
    await renderDialog({ initialSection: "memory" });
    const goal = page.getByLabelText("Initial goal");
    await goal.fill("never mind");
    await discard().click();
    await expect.element(goal).toHaveValue("ship it");
    await vi.waitFor(() => expect(discard().elements()).toHaveLength(0));
    expect(api.projectAgent.configure).not.toHaveBeenCalled();
  });

  it("saves an edited text when the user leaves the field", async () => {
    await renderDialog();
    const instructions = page.getByRole("textbox", { name: "Instructions" });
    await expect.element(instructions).toHaveValue("Be nice.");
    await instructions.fill("Always write tests first.");
    await userEvent.keyboard("{Tab}{Tab}{Tab}");

    await vi.waitFor(() =>
      expect(api.projectAgent.writeDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          logicalPath: "instructions.md",
          content: "Always write tests first.",
          expectedRevision: 1,
        }),
      ),
    );
  });

  it("keeps the typed text when the hub changed elsewhere, then lets the user replace it", async () => {
    await renderDialog({ initialSection: "memory" });
    const goal = page.getByLabelText("Initial goal");
    await goal.fill("my goal");
    changeHubElsewhere({ goal: "their goal" });

    await saveChanges().click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("changed somewhere else");
    await expect.element(goal).toHaveValue("my goal");
    expect(hub.config?.goal).toBe("their goal");

    await saveChanges().click();
    await vi.waitFor(() => expect(hub.config?.goal).toBe("my goal"));
    await vi.waitFor(() => expect(page.getByRole("alert").elements()).toHaveLength(0));
  });

  it("shows the other version after a conflict is discarded", async () => {
    await renderDialog({ initialSection: "memory" });
    const goal = page.getByLabelText("Initial goal");
    await goal.fill("my goal");
    changeHubElsewhere({ goal: "their goal" });
    await saveChanges().click();
    await expect.element(page.getByRole("alert")).toBeInTheDocument();

    await discard().click();
    await expect.element(goal).toHaveValue("their goal");
    expect(hub.config?.goal).toBe("their goal");
  });

  it("saves edited text on close, and stays open on the text that could not be saved", async () => {
    const onOpenChange = vi.fn();
    await renderDialog({ initialSection: "memory", onOpenChange });
    await page.getByLabelText("Initial goal").fill("my goal");
    await openSection("Usage");
    await vi.waitFor(() => expect(hub.config?.goal).toBe("my goal"));

    await openSection("Memory");
    api.projectAgent.configure.mockRejectedValue(new Error("Server is offline"));
    await page.getByLabelText("Initial goal").fill("a newer goal");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("alert")).toHaveTextContent("Server is offline");
    await expect.element(page.getByLabelText("Initial goal")).toHaveValue("a newer goal");
    expect(onOpenChange).not.toHaveBeenCalled();

    api.projectAgent.configure.mockImplementation(async (input: ProjectAgentConfigureInput) =>
      saveHub(input),
    );
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(hub.config?.goal).toBe("a newer goal");
  });

  it("waits for a choice in progress on close, and stays open when it fails", async () => {
    const onOpenChange = vi.fn();
    let fail: (error: Error) => void = () => undefined;
    api.projectAgent.configure.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    await renderDialog({ onOpenChange });
    await page.getByRole("button", { name: "Hub icon", exact: true }).click();
    await page.getByRole("radio", { name: "Brain", exact: true }).click();
    await vi.waitFor(() => expect(api.projectAgent.configure).toHaveBeenCalledOnce());
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();

    fail(new Error("Server is offline"));
    await expect.element(page.getByRole("alert")).toHaveTextContent("Server is offline");
    expect(onOpenChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("shows the effective ceiling for a legacy limit and keeps the saved value until it is changed", async () => {
    hub = overview({
      config: { ...hub.config!, limits: { ...hub.config!.limits, maxConcurrentWorkers: 16 } },
    });
    await renderDialog();
    await expect
      .element(page.getByRole("combobox", { name: "Parallel threads" }))
      .toHaveTextContent("8");

    await page.getByRole("button", { name: "Hub icon", exact: true }).click();
    await page.getByRole("radio", { name: "Brain", exact: true }).click();
    await vi.waitFor(() => expect(api.projectAgent.configure).toHaveBeenCalledOnce());
    expect(lastConfigure().limits?.maxConcurrentWorkers).toBe(16);
    await userEvent.keyboard("{Escape}");

    await page.getByRole("combobox", { name: "Parallel threads" }).click();
    await page.getByRole("option", { name: "8", exact: true }).click();
    await vi.waitFor(() => expect(hub.config?.limits.maxConcurrentWorkers).toBe(8));
  });

  it("saves and clears the coordinator icon and color", async () => {
    await renderDialog();
    await page.getByRole("button", { name: "Hub icon", exact: true }).click();
    const brain = page.getByRole("radio", { name: "Brain", exact: true });
    await brain.click();
    await expect.element(brain).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: "Violet", exact: true }).click();
    await vi.waitFor(() =>
      expect(hub.config).toMatchObject({ coordinatorIcon: "brain", coordinatorColor: "violet" }),
    );

    await page.getByRole("button", { name: "Reset icon and color" }).click();
    await expect.element(brain).toHaveAttribute("aria-checked", "false");
    await vi.waitFor(() =>
      expect(hub.config).toMatchObject({ coordinatorIcon: "hub", coordinatorColor: "default" }),
    );
  });

  it("renames the hub with Enter, also after Pause and Resume", async () => {
    await renderDialog({ initialSection: "advanced" });
    api.projectAgent.pauseGroup.mockImplementation(async () => {
      changeHubElsewhere({ pausedAt: "2026-09-02T00:00:00.000Z" });
      return hub;
    });
    api.projectAgent.resumeGroup.mockImplementation(async () => {
      changeHubElsewhere({ pausedAt: null });
      return hub;
    });
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: "Pause", exact: true }))
      .toBeInTheDocument();

    await openSection("General");
    await page.getByLabelText("Hub name").fill("beta");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(api.orchestration.dispatchCommand).toHaveBeenCalledWith(
        expect.objectContaining({ type: "project.meta.update", title: "beta" }),
      ),
    );
    expect(lastConfigure()).toMatchObject({ coordinatorName: "beta", expectedRevision: 6 });
  });

  it("deletes a note after a confirmation and never offers to delete MEMORY.md", async () => {
    const note = (logicalPath: string): ProjectDocumentHead => ({
      projectId: PROJECT_ID,
      logicalPath,
      revision: 1,
      contentHash: "h",
      diskHash: "h",
      conflictPending: false,
      updatedAt: "2026-09-01T00:00:00.000Z",
    });
    let documents = [
      note("memory/MEMORY.md"),
      note("memory/2026-09-01-release-day.md"),
      note("memory/style.md"),
    ];
    api.projectAgent.listDocuments.mockImplementation(async () => ({ documents }));
    api.projectAgent.forget.mockImplementation(async (input: { path: string }) => {
      documents = documents.filter((document) => document.logicalPath !== input.path);
      return {};
    });
    await renderDialog({ initialSection: "memory" });

    await page.getByRole("button", { name: "MEMORY.md", exact: true }).click();
    await expect.element(page.getByRole("region", { name: "MEMORY.md" })).toBeInTheDocument();
    expect(page.getByRole("button", { name: "Delete MEMORY.md" }).elements()).toHaveLength(0);
    await page.getByRole("button", { name: "Memory", exact: true }).last().click();

    const openNote = page.getByRole("button", {
      name: "2026-09-01-release-day.md",
      exact: true,
    });
    await openNote.click();
    const deleteNote = page.getByRole("button", { name: "Delete 2026-09-01-release-day.md" });
    await deleteNote.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    expect(api.projectAgent.forget).not.toHaveBeenCalled();

    await deleteNote.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await vi.waitFor(() =>
      expect(api.projectAgent.forget).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: PROJECT_ID,
          path: "memory/2026-09-01-release-day.md",
        }),
      ),
    );
    await vi.waitFor(() => expect(openNote.elements()).toHaveLength(0));
    await expect
      .element(page.getByRole("button", { name: "style.md", exact: true }))
      .toBeInTheDocument();
  });

  it("shows tokens by thread, the coordinator's share, and what was not reported", async () => {
    const usage: HubUsageResult = {
      projectId: PROJECT_ID,
      threads: [
        {
          threadId: ThreadId.makeUnsafe("thread-1"),
          title: "alpha",
          role: "coordinator",
          deleted: false,
          tokens: 25_000,
        },
        {
          threadId: ThreadId.makeUnsafe("worker-1"),
          title: "Write the parser",
          role: "thread",
          deleted: false,
          tokens: 75_000,
        },
        {
          threadId: ThreadId.makeUnsafe("worker-2"),
          title: "Check the links",
          role: "thread",
          deleted: false,
          tokens: null,
        },
      ],
    };
    api.projectAgent.getUsage.mockResolvedValue(usage);
    const onOpenChange = vi.fn();
    await renderDialog({ initialSection: "usage", onOpenChange });
    await expect.element(page.getByText("100K", { exact: true })).toBeInTheDocument();
    await expect.element(page.getByText("25%", { exact: true })).toBeInTheDocument();
    await expect.element(page.getByText("Write the parser")).toBeInTheDocument();
    await expect
      .element(page.getByRole("row", { name: /Write the parser/ }).getByText("75K"))
      .toBeInTheDocument();
    await expect.element(page.getByText("Not reported", { exact: true })).toBeInTheDocument();

    (page.getByRole("button", { name: "Write the parser" }).element() as HTMLButtonElement).click();
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(appHistory.location.href).toBe("/thread-1?hubWorker=worker-1");
    appHistory.push("/");
  });

  it("saves the per-hub choice to continue after a usage limit", async () => {
    await renderDialog();
    const autoContinue = page.getByRole("switch", {
      name: "Continue threads automatically when usage limits reset",
    });
    await expect.element(autoContinue).toBeChecked();
    await autoContinue.click();
    await expect.element(autoContinue).not.toBeChecked();
    expect(settings.hubs[PROJECT_ID]?.autoContinueAfterUsageLimits).toBe(false);
    await autoContinue.click();
    await expect.element(autoContinue).toBeChecked();
    expect(settings.hubs[PROJECT_ID]?.autoContinueAfterUsageLimits).toBe(true);
  });

  it("says when the per-hub choice has no effect because the global setting is off", async () => {
    settings = { ...settings, autoResumeAfterUsageLimits: false };
    await renderDialog();
    await expect
      .element(page.getByText(/This has no effect until you turn on/))
      .toBeInTheDocument();
  });

  it.each([
    ["Coordinator", "coordinatorPosts"],
    ["Errors", "errors"],
  ] as const)("saves the %s notification choice for this hub", async (name, key) => {
    await renderDialog({ initialSection: "notifications" });
    const toggle = page.getByRole("switch", { name, exact: true });
    await expect.element(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-checked", "false");
    expect(settings.hubs[PROJECT_ID]?.notifications).toEqual({
      ...DEFAULT_HUB_SETTINGS.notifications,
      [key]: false,
    });
  });

  it("saves which thread events notify for this hub", async () => {
    await renderDialog({ initialSection: "notifications" });
    const threads = page.getByRole("combobox", { name: "Threads" });
    await threads.click();
    await page.getByRole("option", { name: "Every reply" }).click();
    await vi.waitFor(() =>
      expect(settings.hubs[PROJECT_ID]?.notifications).toMatchObject({
        everyTurn: true,
        needsInput: true,
      }),
    );
    await expect
      .element(page.getByRole("switch", { name: "Coordinator", exact: true }))
      .toBeDisabled();
    await threads.click();
    await page.getByRole("option", { name: "Never" }).click();
    await vi.waitFor(() =>
      expect(settings.hubs[PROJECT_ID]?.notifications).toMatchObject({
        everyTurn: false,
        needsInput: false,
      }),
    );
  });

  it("turns every notification for this hub off and back to the earlier choices", async () => {
    await renderDialog({ initialSection: "notifications" });
    await page.getByRole("switch", { name: "Errors", exact: true }).click();
    await vi.waitFor(() =>
      expect(settings.hubs[PROJECT_ID]?.notifications).toMatchObject({ errors: false }),
    );
    const all = page.getByRole("switch", { name: "Notify me about this hub" });
    await all.click();
    await vi.waitFor(() =>
      expect(settings.hubs[PROJECT_ID]?.notifications).toEqual({
        coordinatorPosts: false,
        errors: false,
        needsInput: false,
        everyTurn: false,
      }),
    );
    await all.click();
    await vi.waitFor(() =>
      expect(settings.hubs[PROJECT_ID]?.notifications).toEqual({
        ...DEFAULT_HUB_SETTINGS.notifications,
        errors: false,
      }),
    );
  });

  it("links and unlinks repositories from Environment", async () => {
    useStore.setState({
      projects: [
        makeProject({ id: PROJECT_ID, kind: "group", name: "alpha", cwd: "/tmp/group" }),
        makeProject({ id: LINKED_ID, name: "linked-repo", cwd: "/tmp/linked" }),
        makeProject({ id: CANDIDATE_ID, name: "candidate-repo", cwd: "/tmp/candidate" }),
      ],
    });
    api.projectAgent.getOverview.mockResolvedValue(overview({ linkedProjectIds: [LINKED_ID] }));
    api.projectAgent.linkProject.mockResolvedValue(overview());
    api.projectAgent.unlinkProject.mockResolvedValue(overview());

    await renderDialog();
    await openSection("Environment");
    await expect.element(page.getByText("linked-repo", { exact: true })).toBeInTheDocument();

    await page.getByRole("button", { name: "Remove" }).click();
    await vi.waitFor(() =>
      expect(api.projectAgent.unlinkProject).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: PROJECT_ID, linkedProjectId: LINKED_ID }),
      ),
    );

    await page.getByRole("button", { name: "Add repository" }).click();
    await page.getByRole("button", { name: /candidate-repo/ }).click();
    await vi.waitFor(() =>
      expect(api.projectAgent.linkProject).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: PROJECT_ID, linkedProjectId: CANDIDATE_ID }),
      ),
    );
  });

  it("closes onboarding on Cancel without deleting the hub", async () => {
    api.projectAgent.getOverview.mockResolvedValue(
      overview({ configured: false, config: null, coordinatorStatus: "unconfigured" }),
    );
    const onOpenChange = vi.fn();
    await renderDialog({ mode: "onboarding", onOpenChange });
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(api.projectAgent.deleteGroup).not.toHaveBeenCalled();
  });

  it("deletes the hub from General after its name is typed, then closes settings", async () => {
    const onOpenChange = vi.fn();
    await renderDialog({ onOpenChange });
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    const confirm = dialog.getByRole("button", { name: "Delete hub", exact: true });
    await dialog.getByRole("textbox").fill("beta");
    await expect.element(confirm).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByRole("textbox").fill(" alpha ");
    await confirm.click();
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false));
    expect(api.projectAgent.deleteGroup).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ projectId: PROJECT_ID, confirmName: "alpha" }),
    );
  });

  it("confirms Saved in the header after a setting saves", async () => {
    await renderDialog();
    await page.getByRole("combobox", { name: "Parallel threads" }).click();
    await page.getByRole("option", { name: "3", exact: true }).click();

    await expect.element(page.getByText("Saved", { exact: true })).toBeVisible();
  });

  it("navigates sections with Arrow, Home, and End keys", async () => {
    await renderDialog();
    const nav = page.getByRole("navigation", { name: "Hub settings sections" });
    const general = nav.getByRole("button", { name: "General" });
    await general.click();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(nav.getByRole("button", { name: "Notifications" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(nav.getByRole("button", { name: "Memory" })).toHaveFocus();
    await expect.element(page.getByLabelText("Initial goal")).toBeInTheDocument();

    await userEvent.keyboard("{End}");
    await expect.element(nav.getByRole("button", { name: "Advanced" })).toHaveFocus();
    await expect
      .element(page.getByRole("button", { name: "Pause", exact: true }))
      .toBeInTheDocument();

    await userEvent.keyboard("{Home}");
    await expect.element(nav.getByRole("button", { name: "General" })).toHaveFocus();
  });

  it("saves multiline text with Cmd/Ctrl+Enter and returns focus after canceling delete", async () => {
    await renderDialog({ initialSection: "memory" });
    const goal = page.getByLabelText("Initial goal");
    await goal.fill("ship fast");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await vi.waitFor(() => expect(hub.config?.goal).toBe("ship fast"));

    await openSection("General");
    const deleteButton = page.getByRole("button", { name: "Delete", exact: true });
    await deleteButton.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
    await expect.element(deleteButton).toHaveFocus();
  });

  it("names the failing lifecycle action in error toasts instead of a generic save title", async () => {
    const toastAdd = vi.spyOn(toastManager, "add");
    api.projectAgent.pauseGroup.mockRejectedValueOnce(new Error("pause failed"));
    api.projectAgent.restartCoordinator.mockRejectedValueOnce(new Error("restart failed"));
    api.projectAgent.archiveGroup.mockRejectedValueOnce(new Error("archive failed"));
    await renderDialog({ initialSection: "advanced" });

    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await vi.waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "Could not pause the hub" }),
      ),
    );

    await page.getByRole("button", { name: "Restart", exact: true }).click();
    await vi.waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "Could not restart the coordinator" }),
      ),
    );

    await openSection("General");
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await vi.waitFor(() =>
      expect(toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({ type: "error", title: "Could not archive the hub" }),
      ),
    );
  });
});
