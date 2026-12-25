import { ProjectId, ThreadId } from "@synara/contracts";
import type {
  ProjectAgentConfig,
  ProjectAgentConfigureInput,
  ProjectAgentOverview,
} from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  createHubSettingsEditor,
  displayedHubSettings,
  hubTextHasConflict,
  type HubInstructionsDocument,
} from "./hubSettingsEditor";

const PROJECT_ID = ProjectId.makeUnsafe("hub-1");

function makeConfig(overrides: Partial<ProjectAgentConfig> = {}): ProjectAgentConfig {
  return {
    projectId: PROJECT_ID,
    coordinatorThreadId: ThreadId.makeUnsafe("coordinator-1"),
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
    revision: 1,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    disabledAt: null,
    goal: "ship it",
    autoMemoryEnabled: true,
    ...overrides,
  };
}

function makeHub() {
  const server = {
    config: makeConfig(),
    instructions: {
      content: "Be nice.",
      revision: 1,
      changedOnDisk: false,
    } as HubInstructionsDocument,
  };
  const overview = () =>
    ({ projectId: PROJECT_ID, config: server.config }) as unknown as ProjectAgentOverview;
  const configure = vi.fn(async (input: ProjectAgentConfigureInput) => {
    if (input.expectedRevision !== server.config.revision) throw new Error("Revision conflict");
    server.config = {
      ...server.config,
      revision: server.config.revision + 1,
      goal: input.goal ?? "",
      autoMemoryEnabled: input.autoMemoryEnabled ?? true,
      limits: { ...server.config.limits, ...input.limits },
    };
    return overview();
  });
  const renameProject = vi.fn(async (_title: string, _previousTitle: string) => undefined);
  const writeInstructions = vi.fn(
    async (input: { content: string; expectedRevision: number; importExternal?: boolean }) => {
      if (input.expectedRevision !== server.instructions.revision) {
        throw new Error("Document conflict");
      }
      server.instructions = {
        content: input.content,
        revision: server.instructions.revision + 1,
        changedOnDisk: false,
      };
      return server.instructions;
    },
  );
  const editor = createHubSettingsEditor({
    projectId: PROJECT_ID,
    configure,
    getOverview: async () => overview(),
    renameProject,
    projectRemoteName: () => undefined,
    readInstructions: async () => server.instructions,
    writeInstructions,
    onSaved: vi.fn(),
    fallbackError: () => "Could not save",
  });
  const receive = () =>
    editor.receive({ config: server.config, projectName: "alpha", defaultModelSelection: null });
  receive();
  editor.receiveInstructions(server.instructions);
  const changeElsewhere = (overrides: Partial<ProjectAgentConfig>) => {
    server.config = { ...server.config, ...overrides, revision: server.config.revision + 1 };
  };
  return { server, editor, configure, renameProject, writeInstructions, receive, changeElsewhere };
}

describe("hub settings editor", () => {
  it("saves a toggle without the text that is still being typed", async () => {
    const { editor, configure, server } = makeHub();
    editor.setText("goal", "half a sen");
    await expect(editor.change({ autoMemoryEnabled: false })).resolves.toBe(true);
    expect(configure.mock.calls[0]?.[0]).toMatchObject({
      goal: "ship it",
      autoMemoryEnabled: false,
    });
    expect(server.config.goal).toBe("ship it");
    expect(editor.getState().text.goal?.value).toBe("half a sen");
  });

  it("sends quick changes one at a time, each on the newest revision", async () => {
    const { editor, configure, server } = makeHub();
    const saves = [
      editor.change({ autoMemoryEnabled: false }),
      editor.change({ maxConcurrentWorkers: 2 }),
    ];
    expect(displayedHubSettings(editor.getState())).toMatchObject({
      autoMemoryEnabled: false,
      maxConcurrentWorkers: 2,
    });
    await expect(Promise.all(saves)).resolves.toEqual([true, true]);
    expect(configure.mock.calls.map(([input]) => input.expectedRevision)).toEqual([1, 2]);
    expect(server.config).toMatchObject({
      autoMemoryEnabled: false,
      limits: { maxConcurrentWorkers: 2 },
    });
  });

  it("repeats a toggle on top of a newer revision and keeps the other change", async () => {
    const { editor, changeElsewhere, server } = makeHub();
    changeElsewhere({ goal: "set by the coordinator" });
    await expect(editor.change({ autoMemoryEnabled: false })).resolves.toBe(true);
    expect(server.config).toMatchObject({
      goal: "set by the coordinator",
      autoMemoryEnabled: false,
    });
  });

  it("keeps both versions of a text that also changed elsewhere until the user picks", async () => {
    const { editor, changeElsewhere, server } = makeHub();
    editor.setText("goal", "mine");
    changeElsewhere({ goal: "theirs" });
    await expect(editor.saveText("goal")).resolves.toBe(false);
    expect(server.config.goal).toBe("theirs");
    expect(editor.getState().text.goal?.value).toBe("mine");
    expect(hubTextHasConflict(editor.getState(), "goal")).toBe(true);

    await expect(editor.saveText("goal", { replace: true })).resolves.toBe(true);
    expect(server.config.goal).toBe("mine");
    expect(editor.getState().text.goal).toBeUndefined();
  });

  it("shows the other version after a discard", () => {
    const { editor, changeElsewhere, receive } = makeHub();
    editor.setText("goal", "mine");
    changeElsewhere({ goal: "theirs" });
    receive();
    editor.discardText("goal");
    expect(editor.getState().text.goal).toBeUndefined();
    expect(displayedHubSettings(editor.getState())?.goal).toBe("theirs");
  });

  it("keeps typed text and reports the reason when the save fails", async () => {
    const { editor, configure } = makeHub();
    configure.mockRejectedValueOnce(new Error("Server is offline"));
    editor.setText("goal", "mine");
    await expect(editor.saveText("goal")).resolves.toBe(false);
    expect(editor.getState().text.goal).toMatchObject({
      value: "mine",
      saving: false,
      error: "Server is offline",
    });
  });

  it("returns a failed toggle to the saved value", async () => {
    const { editor, configure } = makeHub();
    configure.mockRejectedValueOnce(new Error("Server is offline"));
    await expect(editor.change({ autoMemoryEnabled: false })).resolves.toBe(false);
    expect(displayedHubSettings(editor.getState())?.autoMemoryEnabled).toBe(true);
    expect(editor.getState().error).toBe("Server is offline");
  });

  it("keeps text typed while an earlier version is being saved", async () => {
    const { editor, server } = makeHub();
    editor.setText("goal", "first");
    const save = editor.saveText("goal");
    await Promise.resolve();
    await Promise.resolve();
    editor.setText("goal", "first and second");
    await save;
    expect(server.config.goal).toBe("first");
    expect(editor.getState().text.goal).toMatchObject({ value: "first and second", base: "first" });
  });

  it("renames the hub once and passes the previous name", async () => {
    const { editor, renameProject } = makeHub();
    editor.setText("name", "beta");
    await expect(editor.saveText("name")).resolves.toBe(true);
    expect(renameProject).toHaveBeenCalledExactlyOnceWith("beta", "alpha");
    expect(displayedHubSettings(editor.getState())?.name).toBe("beta");
  });

  it("imports an edit made on disk before it replaces the instructions", async () => {
    const { editor, server, writeInstructions } = makeHub();
    server.instructions = { content: "Edited in a file.", revision: 1, changedOnDisk: true };
    editor.setText("instructions", "Written here.");
    editor.receiveInstructions(server.instructions);
    await expect(editor.saveText("instructions")).resolves.toBe(false);
    expect(writeInstructions).not.toHaveBeenCalled();

    await expect(editor.saveText("instructions", { replace: true })).resolves.toBe(true);
    expect(writeInstructions.mock.calls.map(([input]) => input)).toEqual([
      { content: "Edited in a file.", expectedRevision: 1, importExternal: true },
      { content: "Written here.", expectedRevision: 2 },
    ]);
  });

  it("names the field that could not be saved when everything is flushed", async () => {
    const { editor, changeElsewhere, receive } = makeHub();
    editor.setText("name", "beta");
    editor.setText("goal", "mine");
    changeElsewhere({ goal: "theirs" });
    receive();
    await expect(editor.saveAllTextAndFindUnsaved()).resolves.toBe("goal");
    expect(editor.getState().text.name).toBeUndefined();
  });
});
