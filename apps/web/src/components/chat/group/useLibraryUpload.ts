import {
  isSkippedLibraryUploadPath,
  LIBRARY_UPLOAD_MAX_FILES,
  type LibraryUploadConflict,
  type ProjectId,
} from "@synara/contracts";
import { LIBRARY_UPLOAD_ROUTE_PATH } from "@synara/shared/binaryTransfer";
import { formatBytes } from "@synara/shared/formatBytes";
import { useEffect, useRef, useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { settleAttempt } from "~/lib/settle";
import { resolveWsHttpUrl } from "~/lib/wsHttpUrl";
import { readNativeApi } from "~/nativeApi";

export type LibraryUploadResolution = "replace" | "keep-both";

interface LibraryUploadItem {
  readonly path: string;
  readonly file: File;
}

interface LibraryUploadBatch {
  readonly projectId: ProjectId;
  readonly directory: string | undefined;
  readonly items: readonly LibraryUploadItem[];
  readonly skippedCount: number;
}

const MAX_NAMED_FILES = 3;

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

async function sendLibraryFile(
  projectId: ProjectId,
  destination: string,
  file: File,
  signal: AbortSignal,
): Promise<void> {
  const slash = destination.lastIndexOf("/");
  const params = new URLSearchParams({ projectId, name: destination.slice(slash + 1) });
  if (slash !== -1) params.set("relativePath", destination.slice(0, slash));
  const url = resolveWsHttpUrl(`${LIBRARY_UPLOAD_ROUTE_PATH}?${params.toString()}`, {
    requireBackend: true,
  });
  const response = await fetch(url, { method: "POST", credentials: "include", body: file, signal });
  if (response.ok) return;
  const payload = (await response.json().catch(() => null)) as { readonly error?: unknown } | null;
  throw new Error(
    typeof payload?.error === "string"
      ? payload.error
      : `Library upload failed with status ${response.status}.`,
  );
}

export function libraryUploadDestination(
  directory: string | undefined,
  path: string,
  renamedTopNames: ReadonlyMap<string, string>,
): string {
  const [topName = "", ...rest] = path.split("/");
  return [directory, renamedTopNames.get(topName) ?? topName, ...rest].filter(Boolean).join("/");
}

export function useLibraryUpload(input: {
  readonly projectId: ProjectId | null;
  readonly refresh: (projectId: ProjectId) => Promise<void>;
}) {
  const { t, formatLocale } = useTranslation();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pending, setPending] = useState<{
    readonly batch: LibraryUploadBatch;
    readonly conflicts: readonly LibraryUploadConflict[];
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const projectIdRef = useRef(input.projectId);

  useEffect(() => {
    projectIdRef.current = input.projectId;
    setProgress(null);
    setPending(null);
    setMessage(null);
    setActive(false);
    return () => {
      projectIdRef.current = null;
    };
  }, [input.projectId]);

  const send = async (batch: LibraryUploadBatch, renamedTopNames: ReadonlyMap<string, string>) => {
    const isShown = () => projectIdRef.current === batch.projectId;
    const total = batch.items.length;
    const controller = new AbortController();
    abortRef.current = controller;
    let done = 0;
    let failure: string | null = null;
    for (const item of batch.items) {
      if (isShown()) setProgress({ done, total });
      failure = await settleAttempt(
        async () => {
          await sendLibraryFile(
            batch.projectId,
            libraryUploadDestination(batch.directory, item.path, renamedTopNames),
            item.file,
            controller.signal,
          );
          return null;
        },
        (cause) =>
          controller.signal.aborted
            ? t("workspace:libraryUploadStopped", { done, total })
            : total === 1
              ? errorMessage(cause)
              : t("workspace:libraryUploadFailed", { done, total, reason: errorMessage(cause) }),
      );
      if (failure !== null) break;
      done += 1;
    }
    await input.refresh(batch.projectId);
    if (failure === null) {
      toastManager.add({
        type: "success",
        title: t("workspace:libraryUploadDone", { count: done }),
        ...(batch.skippedCount > 0
          ? { description: t("workspace:libraryUploadSkipped", { count: batch.skippedCount }) }
          : {}),
      });
    }
    if (!isShown()) {
      if (failure !== null) toastManager.add({ type: "error", title: failure });
      return;
    }
    if (failure !== null) setMessage(failure);
    setProgress(null);
    setActive(false);
  };

  const start = async (directory: string | undefined, files: readonly File[]) => {
    const projectId = projectIdRef.current;
    const library = readNativeApi()?.projectAgent.library;
    if (!projectId || !library || files.length === 0 || active) return;
    const isShown = () => projectIdRef.current === projectId;
    const items = files
      .map((file) => ({ path: file.webkitRelativePath || file.name, file }))
      .filter((item) => !isSkippedLibraryUploadPath(item.path));
    if (items.length === 0) {
      setMessage(t("workspace:libraryUploadNothing"));
      return;
    }
    if (items.length > LIBRARY_UPLOAD_MAX_FILES) {
      setMessage(
        t("workspace:libraryUploadTooMany", {
          total: items.length.toLocaleString(formatLocale),
          limit: LIBRARY_UPLOAD_MAX_FILES.toLocaleString(formatLocale),
        }),
      );
      return;
    }
    setMessage(null);
    setActive(true);
    const plan = await settleAttempt(
      () =>
        library.planUpload({
          projectId,
          ...(directory ? { relativeDirectory: directory } : {}),
          files: items.map((item) => ({ path: item.path, sizeBytes: item.file.size })),
        }),
      (cause) => {
        if (isShown()) setMessage(errorMessage(cause));
        return null;
      },
    );
    if (!isShown()) return;
    if (plan === null) {
      setActive(false);
      return;
    }
    if (plan.oversized.length > 0) {
      const named = plan.oversized
        .slice(0, MAX_NAMED_FILES)
        .map((path) => path.split("/").at(-1))
        .join(", ");
      const more = plan.oversized.length - MAX_NAMED_FILES;
      setMessage(
        t("workspace:libraryUploadTooLarge", {
          count: plan.oversized.length,
          limit: formatBytes(plan.maxFileBytes),
          names:
            more > 0 ? t("workspace:libraryUploadTooLargeMore", { names: named, more }) : named,
        }),
      );
    } else if (plan.accepted.length === 0) {
      setMessage(t("workspace:libraryUploadNothing"));
    }
    const accepted = new Set(plan.accepted);
    const batch = {
      projectId,
      directory,
      items: items.filter((item) => accepted.has(item.path)),
      skippedCount: files.length - items.length + plan.skipped.length,
    };
    if (batch.items.length === 0) {
      setActive(false);
    } else if (plan.conflicts.length > 0) {
      setPending({ batch, conflicts: plan.conflicts });
    } else {
      await send(batch, new Map());
    }
  };

  const resolveConflicts = (resolution: LibraryUploadResolution | null) => {
    if (!pending) return;
    setPending(null);
    if (resolution === null) {
      setActive(false);
      return;
    }
    void send(
      pending.batch,
      new Map(
        resolution === "replace"
          ? []
          : pending.conflicts.map((conflict) => [conflict.name, conflict.keepBothName]),
      ),
    );
  };

  return {
    active,
    progress,
    message,
    conflicts: pending?.conflicts ?? null,
    start,
    resolveConflicts,
    stop: () => abortRef.current?.abort(),
    dismissMessage: () => setMessage(null),
  };
}
