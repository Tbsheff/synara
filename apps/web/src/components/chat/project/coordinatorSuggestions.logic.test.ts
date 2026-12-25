import { ProjectId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  COORDINATOR_SUGGESTION_CHIPS,
  isFirstHub,
  shouldShowCoordinatorSuggestions,
  visibleCoordinatorSuggestionChips,
} from "./coordinatorSuggestions.logic";

describe("shouldShowCoordinatorSuggestions", () => {
  it("shows chips only on a coordinator thread with one assistant message and no user messages", () => {
    expect(
      shouldShowCoordinatorSuggestions({
        isCoordinatorThread: true,
        messages: [{ role: "assistant" }],
      }),
    ).toBe(true);
    expect(
      shouldShowCoordinatorSuggestions({
        isCoordinatorThread: false,
        messages: [{ role: "assistant" }],
      }),
    ).toBe(false);
    expect(
      shouldShowCoordinatorSuggestions({
        isCoordinatorThread: true,
        messages: [{ role: "assistant" }, { role: "user" }],
      }),
    ).toBe(false);
    expect(
      shouldShowCoordinatorSuggestions({
        isCoordinatorThread: true,
        messages: [{ role: "assistant" }, { role: "assistant" }],
      }),
    ).toBe(false);
    expect(COORDINATOR_SUGGESTION_CHIPS).toHaveLength(3);
  });
});

describe("visibleCoordinatorSuggestionChips", () => {
  it("shows every chip while the hub's setup is unknown", () => {
    expect(
      visibleCoordinatorSuggestionChips({
        hasGoal: undefined,
        instructionsConfigured: undefined,
        linkedProjectCount: 0,
      }),
    ).toEqual(["Connect repositories", "Add a goal", "Write instructions"]);
  });

  it("hides the chip for each setting that is already filled", () => {
    expect(
      visibleCoordinatorSuggestionChips({
        hasGoal: true,
        instructionsConfigured: true,
        linkedProjectCount: 2,
      }),
    ).toEqual([]);
    expect(
      visibleCoordinatorSuggestionChips({
        hasGoal: true,
        instructionsConfigured: false,
        linkedProjectCount: 0,
      }),
    ).toEqual(["Connect repositories", "Write instructions"]);
    expect(
      visibleCoordinatorSuggestionChips({
        hasGoal: false,
        instructionsConfigured: false,
        linkedProjectCount: 1,
      }),
    ).toEqual(["Add a goal", "Write instructions"]);
  });
});

describe("isFirstHub", () => {
  const hub = (id: string, configured = true) => ({
    projectId: ProjectId.makeUnsafe(id),
    configured,
  });
  const check = (overrides: Partial<Parameters<typeof isFirstHub>[0]>) =>
    isFirstHub({
      projectId: ProjectId.makeUnsafe("a"),
      hubs: [hub("a")],
      loaded: true,
      mateProjectIds: new Set(),
      ...overrides,
    });

  it("counts only configured hubs that are not Mates", () => {
    expect(check({})).toBe(true);
    expect(check({ hubs: [hub("a"), hub("b")] })).toBe(false);
    expect(check({ hubs: [hub("a"), hub("draft", false)] })).toBe(true);
    expect(
      check({
        hubs: [hub("a"), hub("mate")],
        mateProjectIds: new Set([ProjectId.makeUnsafe("mate")]),
      }),
    ).toBe(true);
  });

  it("stays off until the hub list and the Mates are known", () => {
    expect(check({ loaded: false })).toBe(false);
    expect(check({ mateProjectIds: null })).toBe(false);
  });
});
