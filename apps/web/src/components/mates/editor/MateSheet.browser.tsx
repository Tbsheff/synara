import "../../../index.css";
import "../kit/holobot.css";
import "./mates.css";

import {
  DEFAULT_SERVER_SETTINGS,
  type MatesUpdateInput,
  type ServerProviderStatus,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { AppSettingsSchema } from "~/appSettings";
import { useMatesStore } from "~/mates/matesStore";
import { makeMate } from "~/mates/matesTestFixtures";
import { useMateEditor } from "./mateEditorStore";

const api = vi.hoisted(() => ({ update: vi.fn(), create: vi.fn() }));
const openMate = vi.hoisted(() => vi.fn());
const statuses = vi.hoisted(() => ({ current: [] as ServerProviderStatus[] }));
const appSettingsMock = vi.hoisted(() => ({
  settings: null as ReturnType<typeof AppSettingsSchema.makeUnsafe> | null,
}));

vi.mock("~/nativeApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/nativeApi")>()),
  readNativeApi: () => ({ mates: api }),
}));
vi.mock("~/components/mates/matesNav", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/mates/matesNav")>()),
  useOpenMate: () => openMate,
}));
vi.mock("~/mates/matesStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/mates/matesStore")>();
  return {
    ...actual,
    useMatesLiveSync: () => undefined,
  };
});
vi.mock("~/hooks/useProviderStatusesForLocalConfig", () => ({
  useProviderStatusesForLocalConfig: () => statuses.current,
}));
vi.mock("~/appSettings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/appSettings")>();
  return {
    ...actual,
    useAppSettings: () => ({
      settings: appSettingsMock.settings ?? actual.AppSettingsSchema.makeUnsafe({}),
      serverSettings: DEFAULT_SERVER_SETTINGS,
    }),
  };
});

import { MateSheetHost } from "./MateSheet";

let client: QueryClient | null = null;

beforeEach(() => {
  api.update.mockReset();
  api.create.mockReset();
  openMate.mockReset();
  appSettingsMock.settings = AppSettingsSchema.makeUnsafe({
    providerOrder: ["codex", "claudeAgent", "antigravity"],
    providerInstances: {
      claudeAgent: { driver: "claudeAgent", enabled: false },
      "claude-hub": {
        driver: "claudeAgent",
        displayName: "Claude Hub",
        accentColor: "#ea580c",
        enabled: true,
      },
    },
  });
  statuses.current = [
    {
      provider: "claudeAgent",
      driver: "claudeAgent",
      instanceId: "claudeAgent",
      displayName: "Claude",
      enabled: false,
      status: "warning",
      available: false,
      authStatus: "unknown",
      checkedAt: "2026-12-17T00:00:00.000Z",
    },
    {
      provider: "claudeAgent",
      driver: "claudeAgent",
      instanceId: "claude-hub",
      displayName: "Claude Hub",
      enabled: true,
      status: "ready",
      available: true,
      authStatus: "authenticated",
      checkedAt: "2026-12-17T00:00:00.000Z",
    },
    {
      provider: "antigravity",
      driver: "antigravity",
      instanceId: "antigravity",
      displayName: "Antigravity",
      enabled: true,
      status: "ready",
      available: true,
      authStatus: "authenticated",
      checkedAt: "2026-12-17T00:00:00.000Z",
    },
  ];
});

afterEach(() => {
  client?.clear();
  client = null;
  useMateEditor.setState(useMateEditor.getInitialState(), true);
  useMatesStore.setState(useMatesStore.getInitialState(), true);
});

describe("MateSheet custom provider instances", () => {
  it("surfaces claude-hub in Chat engine and Task engine and saves without a disabled-provider error", async () => {
    const synMate = makeMate({
      kind: "main",
      name: "SynMate",
      modelSelection: { provider: "claudeAgent", model: "claude-opus-4-6" },
      taskModelSelection: { provider: "claudeAgent", model: "claude-sonnet-4-6" },
    });
    api.update.mockImplementation(async (input: MatesUpdateInput) => ({
      ...synMate,
      modelSelection: input.modelSelection ?? synMate.modelSelection,
      taskModelSelection: input.taskModelSelection ?? synMate.taskModelSelection,
      revision: synMate.revision + 1,
    }));
    useMatesStore.setState({
      ...useMatesStore.getInitialState(),
      status: "ready",
      data: {
        ...useMatesStore.getInitialState().data,
        mates: [synMate],
      },
    });
    useMateEditor.getState().openEdit(synMate.id);

    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const screen = await render(
      <QueryClientProvider client={client}>
        <MateSheetHost />
      </QueryClientProvider>,
    );
    try {
      await page.getByRole("button", { name: /Chat engine/i }).click();
      await expect
        .element(page.getByRole("menuitemradio", { name: /^Claude\b.*Disabled/i }))
        .toHaveAttribute("aria-disabled", "true");
      await page.getByRole("menuitemradio", { name: /^Claude Hub$/i }).click();

      await page.getByRole("button", { name: /Task engine/i }).click();
      await page.getByRole("menuitemradio", { name: /^Claude Hub$/i }).click();

      await page.getByRole("button", { name: /^Save$/i }).click();
      await expect.poll(() => api.update.mock.calls.length).toBe(1);
      expect(api.update.mock.calls[0]![0]).toMatchObject({
        id: synMate.id,
        modelSelection: {
          provider: "claudeAgent",
          instanceId: "claude-hub",
          model: "claude-opus-4-6",
        },
        taskModelSelection: {
          provider: "claudeAgent",
          instanceId: "claude-hub",
          model: "claude-sonnet-4-6",
        },
      });
      expect(page.getByRole("alert").elements()).toHaveLength(0);
    } finally {
      await screen.unmount();
    }
  });
});
