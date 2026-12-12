import { DEFAULT_SERVER_SETTINGS, type UsageLimitSourceConfig } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  planUsageLimitSourceSecrets,
  preserveRedactedUsageLimitSourcePatch,
  redactUsageLimitSources,
  usageLimitSourceSecretName,
} from "./usageLimitSourceSecrets";

const hub = {
  kind: "cliproxy" as const,
  url: "http://127.0.0.1:8317",
  managementKey: "hub-test-key",
  enabled: true,
} satisfies UsageLimitSourceConfig;

describe("usage limit source secrets", () => {
  it("restores a saved key when the client sends the redaction marker", () => {
    const current = {
      ...DEFAULT_SERVER_SETTINGS,
      usageLimitSources: { "cliproxy-local": hub },
    };
    const patch = preserveRedactedUsageLimitSourcePatch(current, {
      usageLimitSources: {
        "cliproxy-local": { ...hub, managementKey: "", managementKeyRedacted: true, label: "Local" },
      },
    });
    expect(patch.usageLimitSources?.["cliproxy-local"]).toMatchObject({
      label: "Local",
      managementKey: "hub-test-key",
    });
    expect(patch.usageLimitSources?.["cliproxy-local"]?.managementKeyRedacted).toBeUndefined();
  });

  it("plans a disk record with no key and a secret write", () => {
    const plan = planUsageLimitSourceSecrets({}, { "cliproxy-local": hub });
    expect(plan.sources["cliproxy-local"]).toMatchObject({
      managementKey: "",
      managementKeyRedacted: true,
    });
    expect(plan.writes).toEqual([
      { name: usageLimitSourceSecretName("cliproxy-local"), value: "hub-test-key" },
    ]);
    expect(JSON.stringify(plan.sources)).not.toContain("hub-test-key");
  });

  it("drops the secret when the source is removed", () => {
    const plan = planUsageLimitSourceSecrets({ "cliproxy-local": hub }, {});
    expect(plan.obsoleteSecretNames).toEqual([usageLimitSourceSecretName("cliproxy-local")]);
    expect(plan.writes).toEqual([]);
  });

  it("redacts a plaintext key for the client", () => {
    const view = redactUsageLimitSources({ "cliproxy-local": hub });
    expect(view["cliproxy-local"]?.managementKey).toBe("");
    expect(view["cliproxy-local"]?.managementKeyRedacted).toBe(true);
    expect(JSON.stringify(view)).not.toContain("hub-test-key");
  });
});
