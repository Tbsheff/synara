import { describe, expect, it } from "vitest";

import {
  resolvePullRequestPillCheckStatus,
  selectPullRequestPillCheckStatus,
} from "./pullRequestPillStatus";

describe("resolvePullRequestPillCheckStatus", () => {
  it("maps passing check rollups to success", () => {
    expect(resolvePullRequestPillCheckStatus([{ status: "success" }])).toBe("success");
    expect(
      resolvePullRequestPillCheckStatus([
        { status: "success" },
        { status: "skipped" },
        { status: "neutral" },
      ]),
    ).toBe("success");
  });

  it("maps failed and cancelled checks to failure, even when other checks are pending or passing", () => {
    expect(resolvePullRequestPillCheckStatus([{ status: "failure" }])).toBe("failure");
    expect(resolvePullRequestPillCheckStatus([{ status: "cancelled" }])).toBe("failure");
    expect(
      resolvePullRequestPillCheckStatus([
        { status: "success" },
        { status: "pending" },
        { status: "failure" },
      ]),
    ).toBe("failure");
    expect(
      resolvePullRequestPillCheckStatus([
        { status: "success" },
        { status: "pending" },
        { status: "cancelled" },
      ]),
    ).toBe("failure");
  });

  it("maps pending, empty, skipped-only, or unloaded checks to neutral", () => {
    expect(resolvePullRequestPillCheckStatus(undefined)).toBe("neutral");
    expect(resolvePullRequestPillCheckStatus(null)).toBe("neutral");
    expect(resolvePullRequestPillCheckStatus([])).toBe("neutral");
    expect(resolvePullRequestPillCheckStatus([{ status: "pending" }])).toBe("neutral");
    expect(resolvePullRequestPillCheckStatus([{ status: "success" }, { status: "pending" }])).toBe(
      "neutral",
    );
    expect(resolvePullRequestPillCheckStatus([{ status: "skipped" }, { status: "neutral" }])).toBe(
      "neutral",
    );
  });

  it("selects check status from a pull request detail payload", () => {
    expect(selectPullRequestPillCheckStatus(undefined)).toBe("neutral");
    expect(selectPullRequestPillCheckStatus({ checks: [{ status: "success" }] })).toBe("success");
    expect(selectPullRequestPillCheckStatus({ checks: [{ status: "failure" }] })).toBe("failure");
    expect(selectPullRequestPillCheckStatus({ checks: [{ status: "pending" }] })).toBe("neutral");
  });
});
