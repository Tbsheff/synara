import type { ProjectId } from "@synara/contracts";
import { LIBRARY_UPLOAD_ROUTE_PATH } from "@synara/shared/binaryTransfer";

import { t } from "~/i18n";
import { resolveWsHttpUrl } from "./wsHttpUrl";

export async function uploadLibraryFile(
  projectId: ProjectId,
  relativePath: string,
  file: File,
): Promise<void> {
  const nameStart = relativePath.lastIndexOf("/") + 1;
  const params = new URLSearchParams({ projectId, name: relativePath.slice(nameStart) });
  if (nameStart > 0) params.set("relativePath", relativePath.slice(0, nameStart - 1));
  const url = resolveWsHttpUrl(`${LIBRARY_UPLOAD_ROUTE_PATH}?${params.toString()}`, {
    requireBackend: true,
  });
  const response = await fetch(url, { method: "POST", credentials: "include", body: file });
  if (response.ok) return;
  const payload = (await response.json().catch(() => null)) as { readonly error?: unknown } | null;
  throw new Error(
    typeof payload?.error === "string"
      ? payload.error
      : t("workspace:hubFileNotAdded", { name: file.name }),
  );
}
