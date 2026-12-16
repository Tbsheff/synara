import { describe, expect, it } from "vitest";

import {
  normalizeHttpsPublicOrigin,
  normalizeLoopbackDevOrigin,
  remoteAccessPolicyError,
} from "./config";

const remoteBase = {
  host: "0.0.0.0",
  authToken: "remote-secret",
  devUrl: undefined,
  publicUrl: undefined,
  allowInsecureRemote: false,
} as const;

describe("remote access policy", () => {
  it("requires authentication when an HTTPS proxy publishes a loopback bind", () => {
    expect(
      remoteAccessPolicyError({
        ...remoteBase,
        host: "127.0.0.1",
        authToken: undefined,
        publicUrl: new URL("https://synara.example.test/"),
      }),
    ).toContain("without SYNARA_AUTH_TOKEN");
  });

  it("rejects invalid public URLs in the shared embedded-server policy", () => {
    for (const publicUrl of [
      new URL("http://synara.example.test/"),
      new URL("https://synara.example.test/app"),
    ]) {
      expect(
        remoteAccessPolicyError({
          ...remoteBase,
          host: "127.0.0.1",
          publicUrl,
        }),
      ).toContain("must be an HTTPS root origin");
    }
  });

  it("accepts only credential-free HTTPS root origins", () => {
    expect(normalizeHttpsPublicOrigin(new URL("https://synara.example.test/"))?.origin).toBe(
      "https://synara.example.test",
    );
    for (const value of [
      "http://synara.example.test/",
      "https://user:pass@synara.example.test/",
      "https://synara.example.test/app",
      "https://synara.example.test/?query=1",
      "https://synara.example.test/#fragment",
    ]) {
      expect(normalizeHttpsPublicOrigin(new URL(value))).toBeNull();
    }
  });

  it("accepts only loopback HTTP root origins for SYNARA_TRUSTED_DEV_ORIGIN", () => {
    expect(normalizeLoopbackDevOrigin(new URL("http://localhost:5733/"))?.origin).toBe(
      "http://localhost:5733",
    );
    expect(normalizeLoopbackDevOrigin(new URL("http://127.0.0.1:5733/"))?.origin).toBe(
      "http://127.0.0.1:5733",
    );
    expect(normalizeLoopbackDevOrigin(new URL("http://[::1]:5733/"))?.origin).toBe(
      "http://[::1]:5733",
    );
    for (const value of [
      "https://localhost:5733/",
      "http://evil.test:5733/",
      "http://localhost:5733/path",
      "http://user:pass@localhost:5733/",
    ]) {
      expect(normalizeLoopbackDevOrigin(new URL(value))).toBeNull();
    }
    expect(
      remoteAccessPolicyError({
        ...remoteBase,
        trustedDevOrigin: new URL("http://localhost:5733/"),
        allowInsecureRemote: true,
      }),
    ).toContain("SYNARA_TRUSTED_DEV_ORIGIN");
  });
});
