import {
  type HubWorkItem,
  type ModelSelection,
  type ProjectActivity,
  type ProjectAgentDeleteGroupResult,
  type ProjectAgentOverview,
  type ProjectAgentStreamEvent,
  type ProjectAgentWorkerRouting,
  type ProjectDocumentHead,
  type ProjectDocumentRevision,
  type ProjectEvidence,
  type ProjectId,
  type ProjectTask,
  type ProjectThreadIndexEntry,
  type ThreadId,
} from "@synara/contracts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { mergeHubWorkItems } from "./hubWorkItems";
import { readNativeApi } from "~/nativeApi";
import {
  appendActivityPage,
  mergeReloadedActivityPage,
  projectAgentOverviewWithConfig,
  projectAgentOverviewConfigured,
} from "./projectAgentOverview.logic";
import { useProjectAgentSummariesStore } from "./useProjectAgentSummaries";
import { settleAttempt } from "~/lib/settle";

function drainThreadIndexRefreshes(
  pending: { inFlight: boolean; queued: boolean },
  refresh: () => Promise<boolean>,
): void {
  void refresh().then((ran) => {
    pending.inFlight = false;
    if (!ran) {
      pending.queued = false;
      return;
    }
    if (!pending.queued) return;
    pending.queued = false;
    pending.inFlight = true;
    drainThreadIndexRefreshes(pending, refresh);
  });
}

type ProjectAgentApi = NonNullable<ReturnType<typeof readNativeApi>>["projectAgent"];
type ProjectAgentDocumentReadResult = Awaited<ReturnType<ProjectAgentApi["readDocument"]>>;

interface CachedProjectAgentEntry {
  overview: ProjectAgentOverview | null;
  tasks: ReadonlyArray<ProjectTask>;
  activity: ReadonlyArray<ProjectActivity>;
  activityCursor: string | null;
  documents: ReadonlyArray<ProjectDocumentHead>;
  threads: ReadonlyArray<ProjectThreadIndexEntry>;
  documentsByPath: Map<string, ProjectAgentDocumentReadResult>;
  documentCacheSeqByPath: Map<string, number>;
  documentCachedFromSeqByPath: Map<string, number>;
}

const MAX_CACHED_PROJECT_AGENTS = 8;
let projectAgentCacheByApi = new WeakMap<
  ProjectAgentApi,
  Map<ProjectId, CachedProjectAgentEntry>
>();
let inFlightPrefetchByApi = new WeakMap<ProjectAgentApi, Set<ProjectId>>();

function getProjectCacheMap(api: ProjectAgentApi): Map<ProjectId, CachedProjectAgentEntry> {
  let map = projectAgentCacheByApi.get(api);
  if (!map) {
    map = new Map();
    projectAgentCacheByApi.set(api, map);
  }
  return map;
}

function readCachedProjectAgentEntry(
  api: ProjectAgentApi | undefined,
  projectId: ProjectId | null,
): CachedProjectAgentEntry | null {
  if (!api || !projectId) return null;
  return getProjectCacheMap(api).get(projectId) ?? null;
}

function ensureCachedProjectAgentEntry(
  api: ProjectAgentApi,
  projectId: ProjectId,
): CachedProjectAgentEntry {
  const map = getProjectCacheMap(api);
  let entry = map.get(projectId);
  if (entry) {
    map.delete(projectId);
    map.set(projectId, entry);
    return entry;
  }
  entry = {
    overview: null,
    tasks: [],
    activity: [],
    activityCursor: null,
    documents: [],
    threads: [],
    documentsByPath: new Map(),
    documentCacheSeqByPath: new Map(),
    documentCachedFromSeqByPath: new Map(),
  };
  map.set(projectId, entry);
  while (map.size > MAX_CACHED_PROJECT_AGENTS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  return entry;
}

export function readCachedProjectAgentDocument(
  projectId: ProjectId | null,
  logicalPath: string,
): ProjectAgentDocumentReadResult | null {
  const api = readNativeApi()?.projectAgent;
  return readCachedProjectAgentEntry(api, projectId)?.documentsByPath.get(logicalPath) ?? null;
}

export function prefetchProjectAgent(projectId: ProjectId): void {
  const api = readNativeApi()?.projectAgent;
  if (!api) return;
  const existing = readCachedProjectAgentEntry(api, projectId);
  if (existing?.overview !== null && existing?.overview !== undefined) {
    return;
  }
  let inFlight = inFlightPrefetchByApi.get(api);
  if (!inFlight) {
    inFlight = new Set();
    inFlightPrefetchByApi.set(api, inFlight);
  }
  if (inFlight.has(projectId)) return;
  inFlight.add(projectId);
  void api
    .getOverview({ projectId })
    .then(async (nextOverview) => {
      if (readNativeApi()?.projectAgent !== api || nextOverview.projectId !== projectId) return;
      const entry = ensureCachedProjectAgentEntry(api, projectId);
      if (entry.overview !== null) return;
      entry.overview = nextOverview;
      if (!nextOverview.configured) return;
      await Promise.allSettled([
        api.listTasks({ projectId, includeArchived: true }).then((list) => {
          if (entry.overview === nextOverview) entry.tasks = list.tasks;
        }),
        api.listActivity({ projectId }).then((page) => {
          if (entry.overview === nextOverview) {
            entry.activity = page.activity;
            entry.activityCursor = page.nextCursor;
          }
        }),
        api.listDocuments({ projectId }).then((list) => {
          if (entry.overview === nextOverview) entry.documents = list.documents;
        }),
        api.listThreadIndex({ projectId }).then((index) => {
          if (entry.overview === nextOverview) entry.threads = index.threads;
        }),
      ]);
    })
    .catch(() => undefined)
    .finally(() => {
      inFlight?.delete(projectId);
    });
}

export function clearProjectAgentCacheForTests(): void {
  projectAgentCacheByApi = new WeakMap();
  inFlightPrefetchByApi = new WeakMap();
}

export function useProjectAgent(input: {
  readonly projectId: ProjectId | null;
  readonly enabled: boolean;
}) {
  const projectId = input.enabled ? input.projectId : null;
  const api = readNativeApi()?.projectAgent;
  const initialCached = readCachedProjectAgentEntry(api, projectId);
  const [overview, setOverview] = useState<ProjectAgentOverview | null>(
    () => initialCached?.overview ?? null,
  );
  const workItemsRef = useRef<{ projectId: ProjectId | null; items: readonly HubWorkItem[] }>({
    projectId: initialCached?.overview?.projectId ?? null,
    items: initialCached?.overview?.hubWorkItems ?? [],
  });
  const mergeWorkItems = useCallback((projectId: ProjectId, items: readonly HubWorkItem[]) => {
    const previous = workItemsRef.current;
    const merged = mergeHubWorkItems(previous.projectId === projectId ? previous.items : [], items);
    workItemsRef.current = { projectId, items: merged };
    return merged;
  }, []);
  const applyOverview = useCallback(
    (next: ProjectAgentOverview) => {
      const hubWorkItems = mergeWorkItems(next.projectId, next.hubWorkItems ?? []);
      setOverview((previous) => {
        if (previous?.projectId !== next.projectId) return { ...next, hubWorkItems };
        const newer =
          previous.config && previous.config.revision > (next.config?.revision ?? 0)
            ? projectAgentOverviewWithConfig(next, previous.config)
            : next;
        return {
          ...newer,
          hubWorkItems,
          goal:
            previous.goal &&
            previous.goal.id === next.goal?.id &&
            previous.goal.revision > next.goal.revision
              ? previous.goal
              : next.goal,
        };
      });
    },
    [mergeWorkItems],
  );
  const [tasks, setTasks] = useState<ReadonlyArray<ProjectTask>>(() => initialCached?.tasks ?? []);
  const [activity, setActivity] = useState<ReadonlyArray<ProjectActivity>>(
    () => initialCached?.activity ?? [],
  );
  const [activityCursor, setActivityCursor] = useState<string | null>(
    () => initialCached?.activityCursor ?? null,
  );
  const [documents, setDocuments] = useState<ReadonlyArray<ProjectDocumentHead>>(
    () => initialCached?.documents ?? [],
  );
  const [threads, setThreads] = useState<ReadonlyArray<ProjectThreadIndexEntry>>(
    () => initialCached?.threads ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<string | null>(null);
  const reportError = useCallback((message: string | null) => {
    errorRef.current = message;
    setError(message);
  }, []);
  const readError = useCallback(() => errorRef.current, []);
  const [busy, setBusy] = useState(false);
  const projectIdRef = useRef(input.projectId);
  const loadGeneration = useRef(0);
  const overviewConfiguredRef = useRef(false);
  // Each visit has its own identity, even when navigating A → B → A.
  const owner = useMemo(() => ({ projectId, api }), [projectId, api]);
  const active = useRef<typeof owner | null>(null);
  const isCurrent = useCallback(
    () => active.current === owner && owner.api === readNativeApi()?.projectAgent,
    [owner],
  );
  const indexGeneration = useRef(0);
  const threadIndexRefreshRef = useRef({ inFlight: false, queued: false });
  const pendingLoad = useRef<Set<ProjectAgentStreamEvent["type"]> | null>(null);
  const prevOwnerRef = useRef<typeof owner | null>(null);
  useLayoutEffect(() => {
    const isInitialOwner = prevOwnerRef.current === null;
    prevOwnerRef.current = owner;
    active.current = owner;
    projectIdRef.current = owner.projectId;
    threadIndexRefreshRef.current = { inFlight: false, queued: false };
    const cached = readCachedProjectAgentEntry(owner.api, owner.projectId);
    workItemsRef.current = {
      projectId: cached?.overview?.projectId ?? null,
      items: cached?.overview?.hubWorkItems ?? [],
    };
    overviewConfiguredRef.current =
      cached?.overview?.projectId === owner.projectId &&
      projectAgentOverviewConfigured(cached?.overview ?? null);
    if (!isInitialOwner) {
      setOverview(cached?.overview ?? null);
      setTasks(cached?.tasks ?? []);
      setActivity(cached?.activity ?? []);
      setActivityCursor(cached?.activityCursor ?? null);
      setDocuments(cached?.documents ?? []);
      setThreads(cached?.threads ?? []);
      setBusy(false);
      reportError(null);
    }
    return () => {
      active.current = null;
      projectIdRef.current = null;
      pendingLoad.current = null;
      ++loadGeneration.current;
      ++indexGeneration.current;
    };
  }, [owner, reportError]);
  useLayoutEffect(() => {
    overviewConfiguredRef.current =
      overview?.projectId === owner.projectId && projectAgentOverviewConfigured(overview);
    if (owner.api && owner.projectId && overview?.projectId === owner.projectId) {
      const entry = ensureCachedProjectAgentEntry(owner.api, owner.projectId);
      entry.overview = overview;
      entry.tasks = tasks;
      entry.activity = activity;
      entry.activityCursor = activityCursor;
      entry.documents = documents;
      entry.threads = threads;
    }
  }, [activity, activityCursor, documents, overview, owner, tasks, threads]);

  const fetchCollections = useCallback(
    async (
      targetApi: ProjectAgentApi,
      targetProjectId: ProjectId,
      changes: ReadonlySet<ProjectAgentStreamEvent["type"]>,
      current: () => boolean,
    ) => {
      const indexRequest = ++indexGeneration.current;
      const results = await Promise.allSettled([
        (async () => {
          const loadedTasks = new Map<ProjectTask["id"], ProjectTask>();
          const seenCursors = new Set<string>();
          let cursor: string | undefined;
          while (true) {
            const list = await targetApi.listTasks({
              projectId: targetProjectId,
              includeArchived: true,
              ...(cursor !== undefined ? { cursor } : {}),
            });
            if (!current()) return;
            for (const task of list.tasks) {
              const existing = loadedTasks.get(task.id);
              if (!existing || existing.revision < task.revision) {
                loadedTasks.set(task.id, task);
              }
            }
            const nextCursor = list.nextCursor ?? null;
            if (!nextCursor || seenCursors.has(nextCursor)) break;
            seenCursors.add(nextCursor);
            cursor = nextCursor;
          }
          if (current())
            setTasks((previous) => {
              if (!changes.has("task-upserted")) return [...loadedTasks.values()];
              const merged = new Map(loadedTasks);
              for (const task of previous)
                if ((merged.get(task.id)?.revision ?? -1) < task.revision)
                  merged.set(task.id, task);
              return [...merged.values()];
            });
        })(),
        targetApi.listActivity({ projectId: targetProjectId }).then((page) => {
          if (!current()) return;
          setActivity((previous) =>
            changes.has("activity-appended")
              ? mergeReloadedActivityPage(previous, page.activity)
              : page.activity,
          );
          setActivityCursor(page.nextCursor);
        }),
        targetApi.listDocuments({ projectId: targetProjectId }).then((list) => {
          if (current())
            setDocuments((previous) => {
              if (!changes.has("document-head-updated")) return list.documents;
              const heads = new Map(list.documents.map((doc) => [doc.logicalPath, doc]));
              for (const doc of previous) {
                if ((heads.get(doc.logicalPath)?.revision ?? 0) < doc.revision)
                  heads.set(doc.logicalPath, doc);
              }
              return [...heads.values()];
            });
        }),
        targetApi.listThreadIndex({ projectId: targetProjectId }).then((index) => {
          if (current() && indexRequest === indexGeneration.current) setThreads(index.threads);
        }),
      ]);
      if (!current()) return;
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    },
    [],
  );

  const reloadCollections = useCallback(async () => {
    if (!isCurrent() || !api || !projectId) return;
    const generation = ++loadGeneration.current;
    const changes = new Set<ProjectAgentStreamEvent["type"]>();
    pendingLoad.current = changes;
    const current = () => isCurrent() && generation === loadGeneration.current;
    await settleAttempt(
      async () => {
        await fetchCollections(api, projectId, changes, current);
      },
      (cause) => {
        if (!current()) return;
        reportError(cause instanceof Error ? cause.message : "Failed to load project coordinator.");
      },
      () => {
        if (current()) pendingLoad.current = null;
      },
    );
  }, [api, fetchCollections, isCurrent, projectId, reportError]);

  const load = useCallback(async () => {
    const runLoad = async (retryOnTimeout: boolean): Promise<void> => {
      if (!isCurrent() || !api || !projectId) return;
      const generation = ++loadGeneration.current;
      const changes = new Set<ProjectAgentStreamEvent["type"]>();
      pendingLoad.current = changes;
      const current = () => isCurrent() && generation === loadGeneration.current;
      await settleAttempt(
        async () => {
          const next = await api.getOverview({ projectId });
          if (!current() || next.projectId !== projectId) return;
          if (!changes.has("snapshot")) {
            const items = mergeWorkItems(projectId, next.hubWorkItems ?? []);
            setOverview((previous) => {
              if (previous?.projectId !== projectId) return { ...next, hubWorkItems: items };
              const merged =
                changes.has("config-upserted") && previous.config
                  ? projectAgentOverviewWithConfig(next, previous.config)
                  : next;
              return {
                ...merged,
                hubWorkItems: items,
                goal: changes.has("goal-upserted") ? previous.goal : next.goal,
                digest: changes.has("digest-upserted") ? previous.digest : next.digest,
              };
            });
          }
          if (next.configured || changes.has("snapshot")) {
            await fetchCollections(api, projectId, changes, current);
          } else {
            setTasks([]);
            setActivity([]);
            setActivityCursor(null);
            setDocuments([]);
            setThreads([]);
          }
          reportError(null);
        },
        async (cause) => {
          if (!current()) return;
          const message =
            cause instanceof Error ? cause.message : "Failed to load project coordinator.";
          if (retryOnTimeout && /timed?\s*out/i.test(message)) {
            pendingLoad.current = null;
            await new Promise<void>((resolve) => {
              window.setTimeout(resolve, 600);
            });
            if (current()) {
              await runLoad(false);
            }
            return;
          }
          reportError(message);
        },
        () => {
          if (current()) pendingLoad.current = null;
        },
      );
    };
    await runLoad(true);
  }, [isCurrent, api, projectId, fetchCollections, mergeWorkItems, reportError]);

  const refreshThreadIndex = useCallback(() => {
    if (!readNativeApi()?.projectAgent || !projectIdRef.current) return;
    const pending = threadIndexRefreshRef.current;
    if (pending.inFlight) {
      pending.queued = true;
      return;
    }
    pending.inFlight = true;
    drainThreadIndexRefreshes(pending, async () => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId) return false;
      const generation = ++indexGeneration.current;
      try {
        const index = await api.projectAgent.listThreadIndex({ projectId });
        if (isCurrent() && indexGeneration.current === generation) {
          setThreads(index.threads);
        }
      } catch {}
      return true;
    });
  }, [isCurrent]);

  useEffect(() => {
    if (!input.enabled || !input.projectId) {
      if (!input.projectId) {
        setOverview(null);
        setTasks([]);
        setActivity([]);
      }
      return;
    }
    void load();
    const api = readNativeApi();
    const subscribedProjectId = input.projectId;
    if (!api?.projectAgent || !subscribedProjectId) return;
    void api.projectAgent.subscribe({ projectId: subscribedProjectId }).catch(() => undefined);
    const unsubscribeEvents = api.projectAgent.onEvent((event: ProjectAgentStreamEvent) => {
      const current = projectIdRef.current;
      if (!current || !isCurrent()) return;
      if (event.type === "snapshot") {
        if (event.overview.projectId === current) {
          const hadPendingLoad = pendingLoad.current !== null;
          pendingLoad.current?.add(event.type);
          applyOverview(event.overview);
          if (!hadPendingLoad) {
            if (event.overview.configured) {
              void reloadCollections();
            } else {
              setTasks([]);
              setActivity([]);
              setActivityCursor(null);
              setDocuments([]);
              setThreads([]);
            }
          }
        }
        return;
      }
      if (event.type === "work-item-upserted") {
        if (event.projectId === current) {
          const items = mergeWorkItems(current, [event.workItem]);
          setOverview((overview) =>
            overview?.projectId === current
              ? {
                  ...overview,
                  hubWorkItems: items,
                }
              : overview,
          );
        }
        return;
      }
      if (event.type === "config-upserted") {
        if (event.config.projectId === current) {
          pendingLoad.current?.add(event.type);
          reportError(null);
          const wasConfigured = overviewConfiguredRef.current;
          setOverview((overview) =>
            overview && overview.projectId === current
              ? projectAgentOverviewWithConfig(overview, event.config)
              : overview,
          );
          if (wasConfigured) {
            refreshThreadIndex();
          } else {
            void load();
          }
        }
        return;
      }
      if (event.type === "goal-upserted") {
        if (event.goal.projectId === current) {
          pendingLoad.current?.add(event.type);
          setOverview((overview) =>
            overview && overview.projectId === current
              ? { ...overview, goal: event.goal }
              : overview,
          );
        }
        return;
      }
      if (event.type === "digest-upserted") {
        if (event.digest.projectId === current) {
          pendingLoad.current?.add(event.type);
          setOverview((overview) =>
            overview && overview.projectId === current
              ? { ...overview, digest: event.digest }
              : overview,
          );
        }
        return;
      }
      if (event.type === "task-upserted") {
        if (event.task.projectId === current) {
          pendingLoad.current?.add(event.type);
          setTasks((tasks) => {
            const index = tasks.findIndex((task) => task.id === event.task.id);
            if (index === -1) return [...tasks, event.task];
            if ((tasks[index]?.revision ?? 0) > event.task.revision) return tasks;
            const next = [...tasks];
            next[index] = event.task;
            return next;
          });
          refreshThreadIndex();
        }
        return;
      }
      if (event.type === "thread-index-upserted") {
        if (event.projectId === current) {
          if (pendingLoad.current || threadIndexRefreshRef.current.inFlight) {
            ++indexGeneration.current;
            refreshThreadIndex();
          }
          setThreads((threads) => {
            const next = [...threads];
            for (const entry of event.threads) {
              const index = next.findIndex((row) => row.threadId === entry.threadId);
              if (index === -1) {
                next.push(entry);
              } else {
                next[index] = entry;
              }
            }
            return next;
          });
        }
        return;
      }
      if (event.type === "activity-appended") {
        if (event.activity.projectId === current) {
          pendingLoad.current?.add(event.type);
          setActivity((activity) =>
            activity.some((entry) => entry.id === event.activity.id)
              ? activity
              : [event.activity, ...activity],
          );
        }
        return;
      }
      if (event.type === "document-head-updated") {
        if (event.head.projectId === current) {
          pendingLoad.current?.add(event.type);
          setDocuments((documents) => {
            const index = documents.findIndex(
              (document) => document.logicalPath === event.head.logicalPath,
            );
            if (index === -1) return [...documents, event.head];
            if ((documents[index]?.revision ?? 0) > event.head.revision) return documents;
            const next = [...documents];
            next[index] = event.head;
            return next;
          });
        }
        return;
      }
    });
    return () => {
      unsubscribeEvents();
      void api.projectAgent.unsubscribe({ projectId: subscribedProjectId }).catch(() => undefined);
    };
  }, [
    input.enabled,
    input.projectId,
    isCurrent,
    load,
    reloadCollections,
    refreshThreadIndex,
    applyOverview,
    mergeWorkItems,
    reportError,
  ]);

  const runMutation = useCallback(
    async (
      work: (
        api: NonNullable<ReturnType<typeof readNativeApi>>["projectAgent"],
        projectId: ProjectId,
      ) => Promise<void>,
    ) => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId) return false;
      const projectAgent = api.projectAgent;
      setBusy(true);
      return settleAttempt(
        async () => {
          await work(projectAgent, projectId);
          if (isCurrent() && projectIdRef.current === projectId) await load();
          return isCurrent();
        },
        (cause) => {
          if (isCurrent() && projectIdRef.current === projectId) {
            reportError(cause instanceof Error ? cause.message : "Project action failed.");
          }
          return false;
        },
        () => {
          if (isCurrent() && projectIdRef.current === projectId) setBusy(false);
        },
      );
    },
    [load, reportError, isCurrent],
  );

  const configure = useCallback(
    async (input: {
      modelSelection: ModelSelection;
      coordinatorName?: string | undefined;
      workerRouting?: ProjectAgentWorkerRouting | undefined;
      limits?:
        | (ProjectAgentOverview["config"] extends infer C
            ? C extends { limits: infer L }
              ? L
              : never
            : never)
        | undefined;
      importedInstructions?: string | undefined;
      expectedRevision?: number | undefined;
      goal?: string | undefined;
      icon?: string | undefined;
      autoMemoryEnabled?: boolean | undefined;
      userDisplayName?: string | undefined;
      requestId?: string | undefined;
      libraryPath?: string | undefined;
      libraryRemoteUrl?: string | undefined;
      libraryPushOnChange?: boolean | undefined;
    }) =>
      runMutation(async (projectAgent, projectId) => {
        const overview = await projectAgent.configure({
          requestId: input.requestId ?? crypto.randomUUID(),
          projectId,
          coordinatorModelSelection: input.modelSelection,
          ...(input.coordinatorName ? { coordinatorName: input.coordinatorName } : {}),
          ...(input.workerRouting ? { workerRouting: input.workerRouting } : {}),
          ...(input.limits ? { limits: input.limits } : {}),
          ...(input.importedInstructions?.trim()
            ? { importedInstructions: input.importedInstructions }
            : {}),
          ...(input.expectedRevision !== undefined
            ? { expectedRevision: input.expectedRevision }
            : {}),
          ...(input.goal !== undefined ? { goal: input.goal } : {}),
          ...(input.icon !== undefined ? { icon: input.icon } : {}),
          ...(input.autoMemoryEnabled !== undefined
            ? { autoMemoryEnabled: input.autoMemoryEnabled }
            : {}),
          ...(input.userDisplayName?.trim()
            ? { userDisplayName: input.userDisplayName.trim() }
            : {}),
          ...(input.libraryPath !== undefined ? { libraryPath: input.libraryPath } : {}),
          ...(input.libraryRemoteUrl !== undefined
            ? { libraryRemoteUrl: input.libraryRemoteUrl }
            : {}),
          ...(input.libraryPushOnChange !== undefined
            ? { libraryPushOnChange: input.libraryPushOnChange }
            : {}),
        });
        if (isCurrent()) useProjectAgentSummariesStore.getState().applyOverview(overview);
      }),
    [runMutation, isCurrent],
  );

  const linkProject = useCallback(
    async (linkedProjectId: ProjectId) =>
      runMutation(async (projectAgent, projectId) => {
        const overview = await projectAgent.linkProject({
          requestId: crypto.randomUUID(),
          projectId,
          linkedProjectId,
        });
        if (isCurrent()) useProjectAgentSummariesStore.getState().applyOverview(overview);
      }),
    [runMutation, isCurrent],
  );

  const unlinkProject = useCallback(
    async (linkedProjectId: ProjectId) =>
      runMutation(async (projectAgent, projectId) => {
        const overview = await projectAgent.unlinkProject({
          requestId: crypto.randomUUID(),
          projectId,
          linkedProjectId,
        });
        if (isCurrent()) useProjectAgentSummariesStore.getState().applyOverview(overview);
      }),
    [runMutation, isCurrent],
  );

  const groupControl = useCallback(
    async (
      projectId: ProjectId,
      call: (
        projectAgent: NonNullable<ReturnType<typeof readNativeApi>>["projectAgent"],
      ) => Promise<ProjectAgentOverview>,
    ) => {
      const api = readNativeApi();
      if (!isCurrent() || !api?.projectAgent) return null;
      const projectAgent = api.projectAgent;
      setBusy(true);
      return settleAttempt(
        async () => {
          const overview = await call(projectAgent);
          if (isCurrent()) useProjectAgentSummariesStore.getState().applyOverview(overview);
          if (isCurrent() && projectIdRef.current === projectId) await load();
          return isCurrent() ? overview : null;
        },
        (cause) => {
          if (isCurrent() && projectIdRef.current === projectId) {
            setError(cause instanceof Error ? cause.message : "Hub action failed.");
          }
          return null;
        },
        () => {
          if (isCurrent() && projectIdRef.current === projectId) setBusy(false);
        },
      );
    },
    [load, isCurrent],
  );

  const pauseGroup = useCallback(
    async (projectId: ProjectId) =>
      groupControl(projectId, (projectAgent) =>
        projectAgent.pauseGroup({ requestId: crypto.randomUUID(), projectId }),
      ),
    [groupControl],
  );

  const resumeGroup = useCallback(
    async (projectId: ProjectId) =>
      groupControl(projectId, (projectAgent) =>
        projectAgent.resumeGroup({ requestId: crypto.randomUUID(), projectId }),
      ),
    [groupControl],
  );

  const archiveGroup = useCallback(
    async (projectId: ProjectId) =>
      groupControl(projectId, (projectAgent) =>
        projectAgent.archiveGroup({ requestId: crypto.randomUUID(), projectId }),
      ),
    [groupControl],
  );

  const unarchiveGroup = useCallback(
    async (projectId: ProjectId) =>
      groupControl(projectId, (projectAgent) =>
        projectAgent.unarchiveGroup({ requestId: crypto.randomUUID(), projectId }),
      ),
    [groupControl],
  );

  const restartCoordinator = useCallback(
    async (projectId: ProjectId) =>
      groupControl(projectId, (projectAgent) =>
        projectAgent.restartCoordinator({ requestId: crypto.randomUUID(), projectId }),
      ),
    [groupControl],
  );

  const deleteGroup = useCallback(
    async (projectId: ProjectId, confirmName: string, options?: { requireEmpty?: boolean }) => {
      const api = readNativeApi();
      if (!isCurrent() || !api?.projectAgent) return null;
      const projectAgent = api.projectAgent;
      setBusy(true);
      return settleAttempt(
        async () => {
          const result: ProjectAgentDeleteGroupResult = await projectAgent.deleteGroup({
            requestId: crypto.randomUUID(),
            projectId,
            confirmName,
            ...(options?.requireEmpty === true ? { requireEmpty: true } : {}),
          });
          return result;
        },
        (cause) => {
          if (isCurrent() && projectIdRef.current === projectId) {
            setError(cause instanceof Error ? cause.message : "Hub action failed.");
          }
          return null;
        },
        () => {
          if (isCurrent() && projectIdRef.current === projectId) setBusy(false);
        },
      );
    },
    [isCurrent],
  );

  const startGoal = useCallback(
    async (objective: string) =>
      runMutation(async (projectAgent, projectId) => {
        await projectAgent.startGoal({
          requestId: crypto.randomUUID(),
          projectId,
          objective,
        });
      }),
    [runMutation],
  );

  const pauseGoal = useCallback(async () => {
    const goal = overview?.goal;
    if (!goal) return;
    await runMutation(async (projectAgent, projectId) => {
      await projectAgent.pauseGoal({
        requestId: crypto.randomUUID(),
        projectId,
        goalId: goal.id,
        expectedRevision: goal.revision,
      });
    });
  }, [overview?.goal, runMutation]);

  const resumeGoal = useCallback(async () => {
    const goal = overview?.goal;
    if (!goal) return;
    await runMutation(async (projectAgent, projectId) => {
      await projectAgent.resumeGoal({
        requestId: crypto.randomUUID(),
        projectId,
        goalId: goal.id,
        expectedRevision: goal.revision,
      });
    });
  }, [overview?.goal, runMutation]);

  const stopGoal = useCallback(async () => {
    const goal = overview?.goal;
    if (!goal) return;
    await runMutation(async (projectAgent, projectId) => {
      await projectAgent.stopGoal({
        requestId: crypto.randomUUID(),
        projectId,
        goalId: goal.id,
        expectedRevision: goal.revision,
      });
    });
  }, [overview?.goal, runMutation]);

  const createTask = useCallback(
    async (title: string) => {
      const goal = overview?.goal;
      if (!goal) return;
      await runMutation(async (projectAgent, projectId) => {
        await projectAgent.createTask({
          requestId: crypto.randomUUID(),
          projectId,
          goalId: goal.id,
          title,
        });
      });
    },
    [overview?.goal, runMutation],
  );

  const acceptTask = useCallback(
    async (task: ProjectTask) =>
      runMutation(async (projectAgent, projectId) => {
        if (task.projectId !== projectId) return;
        await projectAgent.updateTask({
          requestId: crypto.randomUUID(),
          projectId,
          taskId: task.id,
          expectedRevision: task.revision,
          accept: true,
        });
      }),
    [runMutation],
  );

  const archiveTask = useCallback(
    async (task: ProjectTask) =>
      runMutation(async (projectAgent, projectId) => {
        if (task.projectId !== projectId) return;
        await projectAgent.updateTask({
          requestId: crypto.randomUUID(),
          projectId,
          taskId: task.id,
          expectedRevision: task.revision,
          archived: true,
        });
      }),
    [runMutation],
  );

  const updateTaskStatus = useCallback(
    async (task: ProjectTask, input: { status?: ProjectTask["status"]; archived?: boolean }) =>
      runMutation(async (projectAgent, projectId) => {
        if (task.projectId !== projectId) return;
        await projectAgent.updateTask({
          requestId: crypto.randomUUID(),
          projectId,
          taskId: task.id,
          expectedRevision: task.revision,
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.archived !== undefined ? { archived: input.archived } : {}),
        });
      }),
    [runMutation],
  );

  const loadEvidence = useCallback(
    async (taskId: ProjectTask["id"]) => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId)
        return [] as ReadonlyArray<ProjectEvidence>;
      const listed = await api.projectAgent.listEvidence({ projectId, taskId });
      return listed.evidence;
    },
    [isCurrent],
  );

  const loadMoreActivity = useCallback(async () => {
    const api = readNativeApi();
    const projectId = projectIdRef.current;
    if (!isCurrent() || !api?.projectAgent || !projectId || !activityCursor) return;
    const page = await api.projectAgent.listActivity({ projectId, cursor: activityCursor });
    if (!isCurrent() || projectIdRef.current !== projectId) return;
    setActivity((current) => appendActivityPage(current, page.activity));
    setActivityCursor(page.nextCursor);
  }, [activityCursor, isCurrent]);

  const excludeThread = useCallback(
    async (threadId: ThreadId, excluded: boolean) =>
      runMutation(async (projectAgent, projectId) => {
        await projectAgent.excludeThread({
          requestId: crypto.randomUUID(),
          projectId,
          threadId,
          excluded,
        });
      }),
    [runMutation],
  );

  const backfillSummaries = useCallback(
    async () =>
      runMutation(async (projectAgent, projectId) => {
        await projectAgent.backfillSummaries({
          requestId: crypto.randomUUID(),
          projectId,
        });
      }),
    [runMutation],
  );

  const refreshDigest = useCallback(
    async () =>
      runMutation(async (projectAgent, projectId) => {
        await projectAgent.refreshDigest({
          requestId: crypto.randomUUID(),
          projectId,
        });
      }),
    [runMutation],
  );

  const readDocument = useCallback(
    async (logicalPath: string, revision?: number) => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId) return null;
      const projectAgent = api.projectAgent;
      const requestSeq =
        revision === undefined
          ? (() => {
              const entry = ensureCachedProjectAgentEntry(projectAgent, projectId);
              const nextSeq = (entry.documentCacheSeqByPath.get(logicalPath) ?? 0) + 1;
              entry.documentCacheSeqByPath.set(logicalPath, nextSeq);
              return nextSeq;
            })()
          : null;
      const result = await projectAgent.readDocument({
        projectId,
        logicalPath,
        ...(revision ? { revision } : {}),
      });
      if (requestSeq !== null && result) {
        const entry = ensureCachedProjectAgentEntry(projectAgent, projectId);
        const existing = entry.documentsByPath.get(logicalPath);
        const cachedFromSeq = entry.documentCachedFromSeqByPath.get(logicalPath) ?? 0;
        const staleRevision =
          existing !== undefined && existing.document.revision > result.document.revision;
        const staleOrder =
          existing !== undefined &&
          existing.document.revision === result.document.revision &&
          cachedFromSeq > requestSeq;
        if (!staleRevision && !staleOrder) {
          entry.documentsByPath.set(logicalPath, result);
          entry.documentCachedFromSeqByPath.set(logicalPath, requestSeq);
        }
      }
      return result;
    },
    [isCurrent],
  );

  const writeDocument = useCallback(
    async (input: {
      logicalPath: string;
      content: string;
      expectedRevision?: number;
      importExternal?: boolean;
    }) => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId) {
        throw new Error("Project coordinator is unavailable.");
      }
      const saved = await api.projectAgent.writeDocument({
        requestId: crypto.randomUUID(),
        projectId,
        logicalPath: input.logicalPath,
        content: input.content,
        ...(input.expectedRevision !== undefined
          ? { expectedRevision: input.expectedRevision }
          : {}),
        ...(input.importExternal ? { importExternal: true } : {}),
      });
      const entry = ensureCachedProjectAgentEntry(api.projectAgent, projectId);
      const cachedDoc = entry.documentsByPath.get(input.logicalPath);
      if (cachedDoc && saved.revision >= cachedDoc.document.revision) {
        const nextSeq = (entry.documentCacheSeqByPath.get(input.logicalPath) ?? 0) + 1;
        entry.documentCacheSeqByPath.set(input.logicalPath, nextSeq);
        entry.documentCachedFromSeqByPath.set(input.logicalPath, nextSeq);
        entry.documentsByPath.set(input.logicalPath, {
          ...cachedDoc,
          document: saved,
          head: {
            ...cachedDoc.head,
            revision: saved.revision,
            contentHash: saved.contentHash,
            conflictPending: false,
          },
        });
      }
      return saved;
    },
    [isCurrent],
  );

  const exportDocuments = useCallback(
    async (logicalPaths: ReadonlyArray<string>, destinationDirectory: string) => {
      const api = readNativeApi();
      const projectId = projectIdRef.current;
      if (!isCurrent() || !api?.projectAgent || !projectId) return;
      await api.projectAgent.exportDocuments({
        requestId: crypto.randomUUID(),
        projectId,
        logicalPaths: [...logicalPaths],
        destinationDirectory,
      });
    },
    [isCurrent],
  );

  return {
    overview,
    tasks,
    activity,
    activityCursor,
    documents,
    threads,
    error,
    busy,
    load,
    readError,
    configure,
    linkProject,
    unlinkProject,
    pauseGroup,
    resumeGroup,
    archiveGroup,
    unarchiveGroup,
    restartCoordinator,
    deleteGroup,
    startGoal,
    pauseGoal,
    resumeGoal,
    stopGoal,
    createTask,
    acceptTask,
    archiveTask,
    updateTaskStatus,
    loadEvidence,
    loadMoreActivity,
    excludeThread,
    backfillSummaries,
    refreshDigest,
    readDocument,
    writeDocument,
    exportDocuments,
    setError,
  };
}

export type LoadedDocument = Awaited<
  ReturnType<ReturnType<typeof useProjectAgent>["readDocument"]>
>;
export type SavedDocument = ProjectDocumentRevision;
