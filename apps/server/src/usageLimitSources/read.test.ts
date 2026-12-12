import { describe, expect, it } from "vitest";

import { readUsageLimitSource, type UsageJsonFetch } from "./read";

const KEY = "hub-test-key";

function jsonResponse(body: unknown, status = 200) {
  return { status, ok: status >= 200 && status < 300, json: body, headers: new Headers() };
}

describe("readUsageLimitSource", () => {
  it("reads Codex and Claude quotas and does not return the management key", async () => {
    const seen: Array<{ url: string; authorization: string | undefined; body: unknown }> = [];
    const fetchImpl: UsageJsonFetch = async (input) => {
      seen.push({
        url: input.url,
        authorization: input.headers?.Authorization,
        body: input.body,
      });
      if (input.url.endsWith("/auth-files")) {
        return jsonResponse({
          files: [
            {
              id: "codex-a.json",
              auth_index: "0",
              provider: "codex",
              email: "ada@example.com",
              id_token: { chatgpt_plan_type: "plus", chatgpt_account_id: "acct-1" },
            },
            {
              id: "claude-a.json",
              auth_index: "1",
              provider: "claude",
              email: "ada@anthropic.example",
            },
            { id: "gemini.json", auth_index: "2", provider: "gemini", disabled: false },
            { id: "off.json", auth_index: "3", provider: "codex", disabled: true },
          ],
        });
      }
      const body = input.body as { url?: string; header?: Record<string, string> };
      if (body.url?.includes("wham/usage")) {
        return jsonResponse({
          status_code: 200,
          body: JSON.stringify({
            plan_type: "plus",
            rate_limit: {
              primary_window: { used_percent: 20, reset_at: 1_900_000_000, limit_window_seconds: 18_000 },
              secondary_window: { used_percent: 40, limit_window_seconds: 604_800 },
            },
          }),
        });
      }
      return jsonResponse({
        status_code: 200,
        body: JSON.stringify({
          five_hour: { utilization: 10, resets_at: "2099-01-01T00:00:00Z" },
          seven_day: { utilization: 50, resets_at: null },
        }),
      });
    };

    const snapshot = await readUsageLimitSource(
      {
        id: "cliproxy-local",
        kind: "cliproxy",
        url: "http://127.0.0.1:8317",
        enabled: true,
        managementKey: KEY,
      },
      fetchImpl,
    );

    expect(snapshot.error).toBeUndefined();
    expect(snapshot.accounts.map((account) => account.label)).toEqual([
      "ada@example.com",
      "ada@anthropic.example",
    ]);
    expect(snapshot.accounts[0]?.windows.map((window) => [window.label, window.usedPercent])).toEqual([
      ["5h", 20],
      ["Weekly", 40],
    ]);
    expect(snapshot.accounts[1]?.windows[0]).toMatchObject({ label: "5h", usedPercent: 10 });
    expect(snapshot.unreadProviders).toEqual(["gemini"]);
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    expect(seen.every((call) => call.authorization === `Bearer ${KEY}`)).toBe(true);
    const usageCall = seen.find((call) => String(call.url).endsWith("/api-call"));
    expect(usageCall?.body).toMatchObject({
      header: { Authorization: "Bearer $TOKEN$", "Chatgpt-Account-Id": "acct-1" },
    });
  });

  it("reports a hub status without the response body", async () => {
    const fetchImpl: UsageJsonFetch = async () =>
      jsonResponse({ managementKey: KEY, detail: "secret body" }, 401);
    const snapshot = await readUsageLimitSource(
      {
        id: "cliproxy-local",
        kind: "cliproxy",
        url: "http://127.0.0.1:8317/",
        enabled: true,
        managementKey: KEY,
      },
      fetchImpl,
    );
    expect(snapshot.error).toBe("The hub answered with HTTP 401.");
    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    expect(JSON.stringify(snapshot)).not.toContain("secret body");
  });

  it("reads an HTTP quota document", async () => {
    const fetchImpl: UsageJsonFetch = async (input) => {
      expect(input.headers?.Authorization).toBe("Bearer token-1");
      return jsonResponse({
        version: 1,
        accounts: [
          {
            id: "work",
            label: "Work",
            windows: [{ label: "Weekly", usedPercent: 12 }],
          },
        ],
      });
    };
    const snapshot = await readUsageLimitSource(
      {
        id: "http-quota",
        kind: "http",
        url: "https://quota.example.com/v1",
        enabled: true,
        managementKey: "token-1",
      },
      fetchImpl,
    );
    expect(snapshot.accounts).toEqual([
      {
        id: "work",
        label: "Work",
        windows: [{ label: "Weekly", usedPercent: 12 }],
      },
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("token-1");
  });
});
