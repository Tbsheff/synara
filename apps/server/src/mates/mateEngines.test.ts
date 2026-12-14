import { describe, expect, it } from "vitest";

import { rankMateProviders } from "./mateEngines.ts";

const allEnabled = () => true;

describe("rankMateProviders", () => {
  it("keeps Codex then Claude first, and trusts an unknown status for them", () => {
    expect(rankMateProviders({ isEnabled: allEnabled, statuses: [] })).toEqual([
      "codex",
      "claudeAgent",
    ]);
  });

  it("falls back to another available provider when neither Codex nor Claude can run", () => {
    expect(
      rankMateProviders({
        isEnabled: (provider) => provider !== "codex" && provider !== "claudeAgent",
        statuses: [
          { provider: "grok", available: true },
          { provider: "cursor", available: false },
        ],
      }),
    ).toEqual(["grok"]);
  });

  it("never falls back to a provider whose status is unknown, disabled, or without a default model", () => {
    expect(
      rankMateProviders({
        isEnabled: (provider) => provider !== "codex" && provider !== "droid",
        statuses: [
          { provider: "claudeAgent", available: false },
          { provider: "droid", available: true },
          { provider: "pi", available: true },
          { provider: "omp", available: true },
        ],
      }),
    ).toEqual([]);
  });

  it("ranks a provider on its best instance when its default instance is disabled", () => {
    expect(
      rankMateProviders({
        isEnabled: allEnabled,
        statuses: [
          { provider: "codex", available: false },
          { provider: "claudeAgent", available: false },
          { provider: "claudeAgent", available: true, authStatus: "authenticated" },
          { provider: "codex", available: true, authStatus: "authenticated" },
          { provider: "grok", available: true },
        ],
      }),
    ).toEqual(["codex", "claudeAgent", "grok"]);
  });
});
