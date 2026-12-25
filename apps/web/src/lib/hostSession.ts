import type { NativeApi } from "@synara/contracts";

import { t } from "~/i18n";
import { readNativeApi } from "~/nativeApi";

export interface HostSession {
  readonly isCurrent: () => boolean;
  readonly call: <T>(request: (api: NativeApi) => Promise<T>) => Promise<T>;
}

export function readHostSession(): HostSession | null {
  const api = readNativeApi();
  if (!api?.projectAgent) return null;
  const isCurrent = () => readNativeApi() === api;
  const assertCurrent = () => {
    if (!isCurrent()) throw new Error(t("workspace:hubHostChanged"));
  };
  return {
    isCurrent,
    call: async (request) => {
      assertCurrent();
      const reply = await request(api);
      assertCurrent();
      return reply;
    },
  };
}

export function requireHostSession(): HostSession {
  const session = readHostSession();
  if (!session) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
  return session;
}
