import type {
  Mate,
  MatesUpdateInput,
  ModelSelection,
  ProjectAgentConfigureInput,
  ProjectAgentOverview,
  ProjectId,
  ThreadId,
} from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { useStore } from "~/store";

const api = vi.hoisted(() => ({
  mates: { update: vi.fn<(input: MatesUpdateInput) => Promise<Mate>>() },
  projectAgent: {
    getOverview: vi.fn<(input: { projectId: ProjectId }) => Promise<ProjectAgentOverview>>(),
    configure: vi.fn<(input: ProjectAgentConfigureInput) => Promise<ProjectAgentOverview>>(),
  },
}));

vi.mock("~/nativeApi", () => ({ readNativeApi: () => api }));
vi.mock("~/components/ui/toast", () => ({ toastManager: { add: vi.fn() } }));

import { saveMateEngineNow } from "./mateEngineSync";
import { useMatesStore } from "./matesStore";
import { makeMate } from "./matesTestFixtures";

const mate = makeMate();
const claude = { provider: "claudeAgent", model: "claude-opus-4-8" } as ModelSelection;
const claudeHub = {
  provider: "claudeAgent",
  model: "claude-sonnet-4-6",
  instanceId: "claudeAgent_6cc673dd-926e-468a-9788-72f6343f623a",
} as ModelSelection;
const codex = { provider: "codex", model: "gpt-6-astra" } as ModelSelection;

beforeEach(() => {
  useMatesStore.setState(useMatesStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  useStore.setState(useStore.getInitialState(), true);
  useMatesStore.setState({ data: { ...useMatesStore.getState().data, mates: [mate] } });
  api.mates.update.mockReset();
  api.projectAgent.getOverview.mockReset();
  api.projectAgent.configure.mockReset();
});

afterEach(() => {
  useMatesStore.setState(useMatesStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  useStore.setState(useStore.getInitialState(), true);
});

describe("saveMateEngineNow", () => {
  it("saves a mate's picks one after another, the latest last", async () => {
    const order: string[] = [];
    let releaseFirst = () => {};
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    api.mates.update.mockImplementation(async (input) => {
      order.push(`start ${input.modelSelection?.provider}`);
      if (input.modelSelection?.provider === "claudeAgent") await firstHeld;
      order.push(`end ${input.modelSelection?.provider}`);
      return { ...mate, modelSelection: input.modelSelection! };
    });

    const first = saveMateEngineNow(mate.threadId, claude);
    const second = saveMateEngineNow(mate.threadId, codex);
    await vi.waitFor(() => expect(order).toEqual(["start claudeAgent"]));
    releaseFirst();
    await Promise.all([first, second]);

    expect(order).toEqual(["start claudeAgent", "end claudeAgent", "start codex", "end codex"]);
    expect(api.mates.update).toHaveBeenLastCalledWith({ id: mate.id, modelSelection: codex });
    expect(useMatesStore.getState().data.mates[0]?.modelSelection).toEqual(codex);
  });

  it("rejects when the server refuses, and the next save still runs", async () => {
    api.mates.update.mockRejectedValueOnce(new Error("Claude is not installed"));
    api.mates.update.mockResolvedValueOnce({ ...mate, modelSelection: codex });

    await expect(saveMateEngineNow(mate.threadId, claude)).rejects.toThrow(
      "Claude is not installed",
    );
    await expect(saveMateEngineNow(mate.threadId, codex)).resolves.toBeUndefined();
    expect(api.mates.update).toHaveBeenCalledTimes(2);
  });

  it("persists a custom provider instance id through projectAgent.configure when the mate store has no entry", async () => {
    useMatesStore.setState(useMatesStore.getInitialState(), true);
    const hubProjectId = "project-hub-1" as ProjectId;
    const coordinatorThreadId = "thread-hub-1" as ThreadId;
    const baseOverview: ProjectAgentOverview = {
      projectId: hubProjectId,
      configured: true,
      config: {
        projectId: hubProjectId,
        coordinatorThreadId,
        coordinatorName: "SynMate",
        coordinatorModelSelection: { provider: "antigravity", model: "gemini-4-neon" },
        limits: {
          maxConcurrentWorkers: 4,
          maxNewWorkersPerTurn: 4,
          maxWorkerCreationsPerGoal: 20,
          maxAutomaticContinuationsPerGoal: 10,
          maxRepairRoundsPerTask: 2,
        },
        captureEnabled: true,
        enabled: true,
        automationId: null,
        revision: 3,
        createdAt: "2026-12-17T00:00:00.000Z",
        updatedAt: "2026-12-17T00:00:00.000Z",
        disabledAt: null,
      },
      linkedProjectIds: [],
      goal: null,
      digest: null,
      blockers: [],
      recentOutcomes: [],
      coordinatorStatus: "idle",
    };
    useProjectAgentSummariesStore.getState().applyOverview(baseOverview);
    api.projectAgent.getOverview.mockResolvedValueOnce(baseOverview);
    api.projectAgent.configure.mockResolvedValueOnce({
      ...baseOverview,
      config: {
        ...baseOverview.config!,
        coordinatorModelSelection: claudeHub,
        revision: 4,
      },
    });

    await saveMateEngineNow(coordinatorThreadId, claudeHub);

    expect(api.mates.update).not.toHaveBeenCalled();
    expect(api.projectAgent.configure).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: hubProjectId,
        coordinatorName: "SynMate",
        coordinatorModelSelection: claudeHub,
        limits: baseOverview.config!.limits,
        captureEnabled: true,
        expectedRevision: 3,
      }),
    );
    expect(
      useProjectAgentSummariesStore.getState().summariesByProjectId.get(hubProjectId)?.revision,
    ).toBe(4);
  });
});
