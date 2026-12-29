import { MessageId, ProjectId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  coordinatorGreetingMessageId,
  isFirstHub,
  visibleCoordinatorSuggestionChips,
} from "./coordinatorSuggestions.logic";

describe("coordinatorGreetingMessageId", () => {
  const id = MessageId.makeUnsafe("welcome");
  const find = (overrides: Partial<Parameters<typeof coordinatorGreetingMessageId>[0]>) =>
    coordinatorGreetingMessageId({
      hasOlderMessages: false,
      messages: [{ id, role: "assistant" }],
      ...overrides,
    });

  it("finds the seeded greeting and keeps it after the user writes", () => {
    expect(find({})).toBe(id);
    expect(
      find({
        messages: [
          { id, role: "assistant" },
          { id: MessageId.makeUnsafe("ask"), role: "user" },
        ],
      }),
    ).toBe(id);
  });

  it("does not take a user message or a partly loaded history for the greeting", () => {
    expect(find({ messages: [] })).toBeNull();
    expect(find({ messages: [{ id, role: "user" }] })).toBeNull();
    expect(find({ hasOlderMessages: true })).toBeNull();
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
