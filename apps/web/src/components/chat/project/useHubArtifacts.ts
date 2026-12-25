import type { ProjectId } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useHubArtifactSeenStore } from "~/hubArtifactSeenStore";
import { readNativeApi } from "~/nativeApi";

import {
  HUB_ARTIFACTS_DIRECTORY,
  isHubArtifactNew,
  loadRecentHubArtifacts,
  type HubArtifact,
} from "./hubArtifacts.logic";

const HUB_ARTIFACTS_REFRESH_MS = 60_000;
const EMPTY_HUB_ARTIFACTS: readonly HubArtifact[] = [];
const BEFORE_ANY_ARTIFACT = new Date(0).toISOString();

export function useHubArtifacts(input: {
  readonly projectId: ProjectId | null;
  readonly enabled: boolean;
  readonly turnSignature: string;
}) {
  const { projectId, turnSignature } = input;
  const { data, refetch } = useQuery({
    queryKey: ["hub-artifacts", projectId],
    queryFn: async () => {
      const library = readNativeApi()?.projectAgent?.library;
      if (!library || !projectId) return null;
      return loadRecentHubArtifacts((cursor) =>
        library.list({
          projectId,
          query: `${HUB_ARTIFACTS_DIRECTORY}/`,
          relativePath: HUB_ARTIFACTS_DIRECTORY,
          ...(cursor === undefined ? {} : { cursor }),
        }),
      );
    },
    enabled: input.enabled && projectId !== null,
    refetchInterval: HUB_ARTIFACTS_REFRESH_MS,
    retry: false,
  });
  const lastSignatureRef = useRef(turnSignature);
  useEffect(() => {
    if (lastSignatureRef.current === turnSignature) return;
    lastSignatureRef.current = turnSignature;
    if (input.enabled && projectId !== null) void refetch();
  }, [input.enabled, projectId, refetch, turnSignature]);

  const seen = useHubArtifactSeenStore((state) =>
    projectId === null ? undefined : state.seenByProjectId[projectId],
  );
  const startTracking = useHubArtifactSeenStore((state) => state.startTracking);
  const markOpened = useHubArtifactSeenStore((state) => state.markOpened);
  const newestAt = data ? (data.artifacts[0]?.modifiedAt ?? BEFORE_ANY_ARTIFACT) : null;
  useEffect(() => {
    if (projectId !== null && newestAt !== null) startTracking(projectId, newestAt);
  }, [newestAt, projectId, startTracking]);

  return {
    root: data?.root ?? null,
    artifacts: data?.artifacts ?? EMPTY_HUB_ARTIFACTS,
    isNew: (artifact: HubArtifact) => isHubArtifactNew(artifact, seen),
    markOpened: (artifact: HubArtifact) => {
      if (projectId !== null) markOpened(projectId, artifact.relativePath, artifact.modifiedAt);
    },
  };
}
