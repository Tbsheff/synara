import { MateCard, ProjectId, ThreadId, type PullRequestDetail } from "@synara/contracts";
import { Option, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  directTaskPrBlocker,
  decideDirectMerge,
  evaluateLinkedPrUpdate,
  hasBlockingPorcelainChanges,
  hasExplicitPrPublishIntent,
  isIgnoredShipScratchPath,
  matchesTaskPrTarget,
  taskPrIntent,
  mergeCardDue,
  mergeCardFor,
  mergeCardId,
  pullRequestTextFor,
  SHIP_WINDOW_MS,
  shipCandidate,
  shipCardFor,
  shipCardId,
  shipReadiness,
  updatePrCardFor,
  updatePrCardId,
  type ShipGitState,
} from "./taskPullRequest.ts";

const NOW = Date.parse("2026-12-10T10:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("shipCandidate", () => {
  const base = {
    state: "idle" as const,
    updatedAt: ago(60_000),
    nowMs: NOW,
    worktreePath: "/tmp/worktrees/fix-picker",
    branch: "fix-picker",
    hasPullRequest: false,
    turnRunning: false,
    lastTurnCompleted: true,
  };

  it("ships a recent idle or completed task with a worktree branch and no pull request", () => {
    expect(shipCandidate(base)).toEqual({ ship: true });
    expect(shipCandidate({ ...base, state: "completed" })).toEqual({ ship: true });
  });

  it("waits for running or failed work, and skips old, PR'd or branchless tasks for good", () => {
    expect(shipCandidate({ ...base, state: "working" })).toMatchObject({
      ship: false,
      retry: true,
    });
    expect(shipCandidate({ ...base, state: "failed" })).toMatchObject({ ship: false, retry: true });
    expect(shipCandidate({ ...base, turnRunning: true })).toMatchObject({
      ship: false,
      retry: true,
    });
    expect(shipCandidate({ ...base, lastTurnCompleted: false })).toEqual({
      ship: false,
      reason: "its last turn did not complete",
      retry: true,
    });
    expect(shipCandidate({ ...base, updatedAt: ago(SHIP_WINDOW_MS + 1_000) })).toMatchObject({
      ship: false,
      retry: false,
    });
    expect(shipCandidate({ ...base, hasPullRequest: true })).toMatchObject({
      ship: false,
      retry: false,
    });
    expect(shipCandidate({ ...base, worktreePath: null })).toMatchObject({
      ship: false,
      retry: false,
    });
  });

  it("holds an explicitly requested task to every rule but the window", () => {
    const stale = { ...base, updatedAt: ago(SHIP_WINDOW_MS + 1_000), requested: true };
    expect(shipCandidate(stale)).toEqual({ ship: true });
    expect(shipCandidate({ ...stale, hasPullRequest: true })).toMatchObject({ ship: false });
    expect(shipCandidate({ ...stale, hasPullRequest: true, allowExistingPr: true })).toEqual({
      ship: true,
    });
    expect(
      shipCandidate({ ...stale, hasPullRequest: true, allowExistingPr: true, turnRunning: true }),
    ).toMatchObject({ ship: false });
    expect(shipCandidate({ ...stale, lastTurnCompleted: false })).toMatchObject({ ship: false });
    expect(shipCandidate({ ...stale, state: "failed" })).toMatchObject({ ship: false });
  });
});

describe("hasExplicitPrPublishIntent & directTaskPrBlocker", () => {
  it("recognizes explicit PR open, publish, push, and update requests", () => {
    for (const text of [
      "publish #53 and make synara allow prs",
      "open a PR for this task",
      "create the pull request",
      "update #53",
      "push the new commits to PR #53",
      "Creami tu la PR della task work-a",
      "Don't merge #53, just publish #53",
      "Don't merge — just cut PRs for everything",
      "ship it",
      "cut prs for everything",
      "cut a PR",
      "open prs",
      "open all PRs",
      "open PRs for everything",
      "create pull requests for all finished tasks",
      "make PRs for the remaining branches",
      "put up PRs for everything",
      "go ahead and cut PRs for everything",
      "yeah, cut prs for everything",
      "ok open prs",
      "let's cut PRs for everything",
      "can you cut PRs for everything?",
      "could you open PRs for these?",
      "clean up `.artifacts` and cut PRs for everything",
      "open a PR for `fix-picker`",
      "clean up & cut PRs for everything",
      "ship everything",
      "ship all of them",
      "publish everything",
      "publish all",
      "push all branches",
      "pr everything",
      "pr this",
      "turn these into PRs",
      "get PRs up for everything",
      "update all open PRs",
    ]) {
      expect(hasExplicitPrPublishIntent([{ text }]), text).toBe(true);
    }
  });

  it("rejects non-PR requests, read-only checks, merges, and negated publish instructions", () => {
    for (const text of [
      "do not cut a pr and merge it then rebuild",
      "cut a PR and merge it then never mind",
      "cut a PR for other/repo and merge it",
      "review this, cut a pr and merge it",
      "Fix the picker bug",
      "Check the status of #53",
      "Review PR #53",
      "Merge #53",
      "Make a plan for PR #53",
      "Update the README for PR #53",
      "Don't open a PR yet",
      "Don't cut a PR yet",
      "Hold off on cutting PRs",
      "Do not push #53",
      "Fix the bug without opening a PR",
      "Fix it, no PR",
      "Fix it, no PRs",
      "Non aprire la PR",
      "Should we open a PR?",
      "open a PR?",
      "open a PR if tests pass",
      "can you open a PR if CI passes?",
      "Check `open a PR`",
      'The worker said "open a PR"',
      "> open a PR",
      "",
    ]) {
      expect(hasExplicitPrPublishIntent([{ text }]), text).toBe(false);
    }
  });

  it("supports plural and batch numbered PR targets without cross-authorizing unrelated PRs", () => {
    expect(matchesTaskPrTarget("publish #53 and #54", 53)).toBe(true);
    expect(matchesTaskPrTarget("publish #53 and #54", 54)).toBe(true);
    expect(matchesTaskPrTarget("publish #53 and #54", 55)).toBe(false);
    expect(matchesTaskPrTarget("publish #53 and #54", null)).toBe(false);
    expect(taskPrIntent("publish #53 and #54", "publish", 53)).toBe(true);
    expect(taskPrIntent("publish #53 and #54", "publish", 54)).toBe(true);
    expect(taskPrIntent("publish #53 and #54", "publish", 55)).toBe(false);
    expect(taskPrIntent("publish #53 and open PRs for the rest", "publish", 53)).toBe(true);
    expect(taskPrIntent("publish #53 and open PRs for the rest", "publish", null)).toBe(true);
    expect(taskPrIntent("publish #53 and open PRs for the rest", "publish", 55)).toBe(false);
    expect(taskPrIntent("merge #53 and #54", "merge", 53)).toBe(true);
    expect(taskPrIntent("merge #53 and #54", "merge", 54)).toBe(true);
    expect(taskPrIntent("merge #53 and #54", "merge", 55)).toBe(false);
    expect(taskPrIntent("merge #53 and #54", "merge", null)).toBe(false);
    expect(taskPrIntent("can you merge #59?", "merge", 59)).toBe(false);
  });

  it("evaluates multi-message publish intent and honors later cancellations", () => {
    expect(
      hasExplicitPrPublishIntent([
        { text: "check the finished branches" },
        { text: "cut prs for everything" },
      ]),
    ).toBe(true);
    expect(
      hasExplicitPrPublishIntent([
        { text: "cut prs for everything" },
        { text: "also clean up `.artifacts`" },
      ]),
    ).toBe(true);
    expect(
      hasExplicitPrPublishIntent([
        { text: "cut prs for everything" },
        { text: "wait, don't open PRs yet" },
      ]),
    ).toBe(false);
    expect(hasExplicitPrPublishIntent([{ text: "cut prs for everything" }, { text: "stop" }])).toBe(
      false,
    );
  });

  it("separates publication and merge commands and checks all numbered targets", () => {
    for (const text of [
      "cut a pr and merge it then rebuild",
      "cut and merge a PR",
      "cut a PR, verify and merge it",
      "Please cut a pull request, then merge it.",
      "create and merge a PR",
      "open a PR and merge it",
      "publish the fix, verify and merge #59",
    ]) {
      expect(taskPrIntent(text, "publish", 59), text).toBe(true);
      expect(taskPrIntent(text, "merge", 59), text).toBe(true);
    }
    for (const text of [
      "i approve",
      "do not cut a pr and merge it then rebuild",
      "cut a PR and merge it then never mind",
      "cut a PR and merge it or wait",
      "cut a PR and merge it then ask me first",
      "cut a PR and merge it then merge #59",
      "cut a PR for other/repo and merge it",
      "cut a PR and merge it for example",
      "review this, cut a pr and merge it",
      "open a PR and merge it then never mind",
      "open a PR or merge it",
      "never create and merge a PR",
      "do not publish the fix, verify and merge #59",
      "merge #58",
      "publish #58 and merge #59",
      "merge #59 if green",
      "merge #59?",
      "merge other/repo#59",
      "merge",
      "review this: merge #59",
      "open a PR, don't merge it",
    ]) {
      expect(taskPrIntent(text, "merge", 59), text).toBe(false);
    }
    expect(taskPrIntent("publish the fix, verify and merge #59", "publish", null)).toBe(false);
    expect(taskPrIntent("never create and merge a PR", "publish", null)).toBe(false);
  });

  it("permits direct publishing only for human-rooted full-access requests with explicit intent", () => {
    const base = {
      humanRooted: true,
      callerRuntimeMode: "full-access" as const,
      sourceRuntimeModes: ["full-access" as const],
      ownerAutonomy: "auto" as const,
      sourceMessages: [{ text: "publish #53" }],
    };
    expect(directTaskPrBlocker(base)).toBeNull();
    expect(directTaskPrBlocker({ ...base, humanRooted: false })).toBeTruthy();
    expect(directTaskPrBlocker({ ...base, callerRuntimeMode: "approval-required" })).toBeTruthy();
    expect(directTaskPrBlocker({ ...base, callerRuntimeMode: "auto" })).toBeTruthy();
    expect(
      directTaskPrBlocker({ ...base, sourceRuntimeModes: ["approval-required"] }),
    ).toBeTruthy();
    expect(directTaskPrBlocker({ ...base, ownerAutonomy: "ask" })).toBeTruthy();
    expect(
      directTaskPrBlocker({ ...base, sourceMessages: [{ text: "Fix the picker bug" }] }),
    ).toBeTruthy();
  });
});

describe("update PR card & evaluateLinkedPrUpdate", () => {
  const detail = {
    repository: "o/r",
    number: 53,
    url: "https://github.com/o/r/pull/53",
    state: "open" as const,
    headBranch: "fix-picker",
    commits: [{ oid: "abc1234" }] as unknown as PullRequestDetail["commits"],
  };

  it("builds a decodable update-PR card recording exact remote and local commits", () => {
    const card = updatePrCardFor({
      taskId: "work-a",
      taskThreadId: ThreadId.makeUnsafe("worker-a"),
      mateId: ProjectId.makeUnsafe("mate-frontend"),
      projectName: "synara",
      taskTitle: "Fix the picker",
      pr: {
        number: 53,
        url: detail.url,
        baseBranch: "main",
        headBranch: "fix-picker",
      },
      prHeadSha: "abc1234",
      localHeadSha: "def5678",
      createdAt: ago(0),
    });
    expect(card.id).toBe(updatePrCardId("worker-a", 53));
    expect(card.kind).toBe("ship-pr");
    expect(card.title).toBe("Push new commits to PR #53 on fix-picker in synara?");
    expect(card.pullRequest).toEqual({
      threadId: "worker-a",
      number: 53,
      url: detail.url,
      baseBranch: "main",
      headBranch: "fix-picker",
      headSha: "abc1234",
      localHeadSha: "def5678",
      taskId: "work-a",
    });
    expect(Option.isSome(Schema.decodeUnknownOption(MateCard)(card))).toBe(true);
  });

  it("distinguishes no-op, clean fast-forward push, and stale/diverged refusals", () => {
    const base = {
      linkedRepo: "o/r",
      remoteRepo: "o/r",
      threadBranch: "fix-picker",
      linkedPrHeadBranch: "fix-picker",
      localHeadSha: "def5678",
      upstreamRef: "origin/fix-picker",
      aheadCount: 1,
      behindCount: 0,
      prHeadIsAncestorOfLocalHead: true,
      detail,
    };
    expect(evaluateLinkedPrUpdate(base)).toEqual({
      action: "push",
      prHeadSha: "abc1234",
      localHeadSha: "def5678",
    });
    expect(evaluateLinkedPrUpdate({ ...base, localHeadSha: "abc1234", aheadCount: 0 })).toEqual({
      action: "noop",
      url: detail.url,
      state: "open",
    });
    expect(evaluateLinkedPrUpdate({ ...base, prHeadIsAncestorOfLocalHead: false })).toMatchObject({
      action: "refuse",
    });
    expect(evaluateLinkedPrUpdate({ ...base, behindCount: 1 })).toMatchObject({ action: "refuse" });
    expect(evaluateLinkedPrUpdate({ ...base, aheadCount: 0 })).toMatchObject({ action: "refuse" });
    expect(evaluateLinkedPrUpdate({ ...base, remoteRepo: "other/r" })).toMatchObject({
      action: "refuse",
    });
    expect(
      evaluateLinkedPrUpdate({ ...base, detail: { ...detail, headBranch: "other" } }),
    ).toMatchObject({ action: "refuse" });
    expect(
      evaluateLinkedPrUpdate({ ...base, detail: { ...detail, state: "merged" } }),
    ).toMatchObject({ action: "refuse" });
    expect(evaluateLinkedPrUpdate({ ...base, expectedPrHeadSha: "old0000" })).toMatchObject({
      action: "refuse",
    });
    expect(evaluateLinkedPrUpdate({ ...base, expectedLocalHeadSha: "old9999" })).toMatchObject({
      action: "refuse",
    });
  });
});

describe("ship card", () => {
  it("asks to push the branch and open a pull request, and decodes", () => {
    const card = shipCardFor({
      taskId: "work-a",
      taskThreadId: ThreadId.makeUnsafe("worker-a"),
      mateId: ProjectId.makeUnsafe("mate-frontend"),
      branch: "fix-picker",
      taskTitle: "Fix the picker",
      createdAt: ago(0),
    });
    expect(card.id).toBe(shipCardId("worker-a"));
    expect(card.kind).toBe("ship-pr");
    expect(card.title).toBe("Open a pull request for fix-picker?");
    expect(card.body).toBe("Fix the picker");
    expect(card.options.map((option) => [option.id, option.label, option.tone])).toEqual([
      ["ship", "Yes now", "primary"],
      ["not-now", "Not now", "dismiss"],
    ]);
    expect(card.task).toEqual({ id: "work-a", threadId: "worker-a", branch: "fix-picker" });
    expect(Option.isSome(Schema.decodeUnknownOption(MateCard)(card))).toBe(true);
  });

  it("names the project with the branch when it is known", () => {
    const card = shipCardFor({
      taskId: "work-a",
      taskThreadId: ThreadId.makeUnsafe("worker-a"),
      mateId: ProjectId.makeUnsafe("mate-frontend"),
      branch: "fix-picker",
      projectName: " synara ",
      taskTitle: "Fix the picker",
      createdAt: ago(0),
    });
    expect(card.title).toBe("Open a pull request for fix-picker in synara?");
    expect(card.task).toEqual({
      id: "work-a",
      threadId: "worker-a",
      branch: "fix-picker",
      projectName: "synara",
    });
    expect(Option.isSome(Schema.decodeUnknownOption(MateCard)(card))).toBe(true);
  });
});

describe("shipReadiness", () => {
  const state: ShipGitState = {
    isRepo: true,
    branch: "fix-picker",
    threadBranch: "fix-picker",
    isDefaultBranch: false,
    upstreamRef: null,
    hasRemote: true,
    hasWorkingTreeChanges: false,
    aheadCount: 2,
    githubReady: true,
  };

  it("ships a clean feature branch with commits ahead, pushed before or not", () => {
    expect(shipReadiness(state)).toEqual({ ready: true });
    expect(shipReadiness({ ...state, upstreamRef: "origin/fix-picker", aheadCount: 0 })).toEqual({
      ready: true,
    });
    expect(shipReadiness({ ...state, upstreamRef: "fork/fix-picker" })).toEqual({ ready: true });
  });

  it("never pushes the default branch or onto another branch's upstream", () => {
    expect(shipReadiness({ ...state, isDefaultBranch: true })).toMatchObject({ ready: false });
    expect(shipReadiness({ ...state, upstreamRef: "origin/main" })).toMatchObject({
      ready: false,
      notable: true,
    });
    expect(shipReadiness({ ...state, branch: "main" })).toMatchObject({ ready: false });
    expect(shipReadiness({ ...state, branch: null })).toMatchObject({ ready: false });
  });

  it("skips repos without a remote, branches with nothing ahead, dirty trees and no gh", () => {
    expect(shipReadiness({ ...state, isRepo: false })).toMatchObject({ ready: false });
    expect(shipReadiness({ ...state, hasRemote: false })).toMatchObject({
      ready: false,
      notable: false,
    });
    expect(shipReadiness({ ...state, aheadCount: 0 })).toMatchObject({
      ready: false,
      notable: false,
    });
    expect(shipReadiness({ ...state, hasWorkingTreeChanges: true })).toMatchObject({
      ready: false,
      notable: true,
    });
    expect(shipReadiness({ ...state, githubReady: false })).toMatchObject({
      ready: false,
      notable: true,
    });
  });

  it("ignores untracked .artifacts and .synara scratch paths while blocking real dirty entries", () => {
    expect(isIgnoredShipScratchPath(".artifacts/")).toBe(true);
    expect(isIgnoredShipScratchPath(".artifacts/proof.png")).toBe(true);
    expect(isIgnoredShipScratchPath("apps/web/.artifacts/shot.png")).toBe(true);
    expect(isIgnoredShipScratchPath(".synara/tmp.json")).toBe(true);
    expect(isIgnoredShipScratchPath("src/app.ts")).toBe(false);

    expect(hasBlockingPorcelainChanges("?? .artifacts/\0")).toBe(false);
    expect(
      hasBlockingPorcelainChanges("?? .artifacts/proof.png\0?? apps/web/.artifacts/shot.png\0"),
    ).toBe(false);
    expect(hasBlockingPorcelainChanges("?? .synara/scratch.tmp\0")).toBe(false);
    expect(hasBlockingPorcelainChanges("?? .artifacts/proof.png\0 M src/app.ts\0")).toBe(true);
    expect(hasBlockingPorcelainChanges("A  .artifacts/proof.png\0")).toBe(true);
    expect(hasBlockingPorcelainChanges(" M .artifacts/proof.png\0")).toBe(true);
    expect(hasBlockingPorcelainChanges("?? notes.txt\0")).toBe(true);
    expect(hasBlockingPorcelainChanges("")).toBeNull();
  });
});

describe("pullRequestTextFor", () => {
  it("uses the task's title and result, and says who opened it", () => {
    expect(
      pullRequestTextFor({
        taskTitle: " Fix the picker ",
        result: "Kept it.",
        mateName: "Frontend",
      }),
    ).toEqual({
      title: "Fix the picker",
      body: "Kept it.\n\nOpened by Synara when Frontend's task finished.",
    });
    const long = pullRequestTextFor({ taskTitle: "T", result: "x".repeat(5_000), mateName: "QA" });
    expect(long.body.startsWith(`${"x".repeat(3_999)}…`)).toBe(true);
    expect(pullRequestTextFor({ taskTitle: "T", result: null, mateName: "QA" }).body).toMatch(
      /^The task filed no result\./u,
    );
  });
});

describe("merge card", () => {
  const pr = {
    number: 12,
    title: "Fix the picker",
    url: "https://github.com/o/r/pull/12",
    baseBranch: "main",
    headBranch: "fix-picker",
  };

  it("asks to merge PR #N into its base with Yes, merge and Not now, and decodes", () => {
    const card = mergeCardFor({
      taskThreadId: ThreadId.makeUnsafe("worker-a"),
      mateId: ProjectId.makeUnsafe("mate-frontend"),
      pr,
      headSha: "abc123",
      createdAt: ago(0),
    });
    expect(card.id).toBe(mergeCardId("worker-a", 12));
    expect(card.title).toBe("Merge PR #12 into main?");
    expect(card.options.map((option) => [option.id, option.label, option.tone])).toEqual([
      ["merge", "Yes, merge", "primary"],
      ["not-now", "Not now", "dismiss"],
    ]);
    expect(card.pullRequest).toMatchObject({ threadId: "worker-a", number: 12, headSha: "abc123" });
    expect(Option.isSome(Schema.decodeUnknownOption(MateCard)(card))).toBe(true);
  });

  it("is due only for a recent settled task with an open, ready pull request", () => {
    const input = { state: "idle" as const, updatedAt: ago(1_000), nowMs: NOW };
    expect(mergeCardDue({ ...input, pr: { state: "open" } })).toBe(true);
    expect(mergeCardDue({ ...input, pr: null })).toBe(false);
    expect(mergeCardDue({ ...input, pr: { state: "merged" } })).toBe(false);
    expect(mergeCardDue({ ...input, pr: { state: "open", isDraft: true } })).toBe(false);
    expect(mergeCardDue({ ...input, state: "failed", pr: { state: "open" } })).toBe(false);
    expect(
      mergeCardDue({ ...input, updatedAt: ago(SHIP_WINDOW_MS + 1), pr: { state: "open" } }),
    ).toBe(false);
  });
});

describe("decideDirectMerge", () => {
  const detail: Parameters<typeof decideDirectMerge>[0]["detail"] = {
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    mergeStateStatus: "CLEAN",
    baseBranch: "main",
    commits: [{ oid: "abc123" }] as unknown as PullRequestDetail["commits"],
    mergeCapabilities: { merge: true, squash: true, rebase: true, deleteBranchOnMerge: false },
  };

  it("merges the head the card asked about, squash first", () => {
    expect(decideDirectMerge({ cardHeadSha: "abc123", cardBaseBranch: "main", detail })).toEqual({
      merge: true,
      method: "squash",
    });
    expect(
      decideDirectMerge({
        cardHeadSha: "abc123",
        cardBaseBranch: "main",
        detail: {
          ...detail,
          mergeability: "unknown",
          mergeStateStatus: null,
          mergeCapabilities: { ...detail.mergeCapabilities, squash: false },
        },
      }),
    ).toEqual({ merge: true, method: "merge" });
  });

  it("refuses a moved head, a missing head, and pull requests GitHub cannot merge", () => {
    const reason = (
      input: Omit<Parameters<typeof decideDirectMerge>[0], "cardBaseBranch"> & {
        readonly cardBaseBranch?: string;
      },
    ) => {
      const decision = decideDirectMerge({ cardBaseBranch: "main", ...input });
      return decision.merge ? null : decision.reason;
    };
    expect(reason({ cardHeadSha: "old", cardBaseBranch: "main", detail })).toMatch(
      /changed since this question/u,
    );
    expect(reason({ cardHeadSha: null, cardBaseBranch: "main", detail })).toMatch(
      /changed since this question/u,
    );
    expect(
      reason({
        cardHeadSha: "abc123",
        cardBaseBranch: "main",
        detail: { ...detail, baseBranch: "release" },
      }),
    ).toBe("The pull request now targets release, not main. Look at it first.");
    expect(reason({ cardHeadSha: "abc123", detail: { ...detail, state: "merged" } })).toBe(
      "It is already merged.",
    );
    expect(reason({ cardHeadSha: "abc123", detail: { ...detail, state: "closed" } })).toMatch(
      /closed/u,
    );
    expect(reason({ cardHeadSha: "abc123", detail: { ...detail, isDraft: true } })).toMatch(
      /draft/u,
    );
    expect(
      reason({ cardHeadSha: "abc123", detail: { ...detail, mergeability: "conflicting" } }),
    ).toBe("It conflicts with main.");
    expect(
      reason({ cardHeadSha: "abc123", detail: { ...detail, mergeStateStatus: "behind" } }),
    ).toMatch(/behind main/u);
    expect(
      reason({ cardHeadSha: "abc123", detail: { ...detail, mergeStateStatus: "BLOCKED" } }),
    ).toMatch(/blocks the merge/u);
    expect(
      reason({
        cardHeadSha: "abc123",
        detail: {
          ...detail,
          mergeCapabilities: {
            merge: false,
            squash: false,
            rebase: false,
            deleteBranchOnMerge: false,
          },
        },
      }),
    ).toMatch(/no merge method/u);
  });
});
