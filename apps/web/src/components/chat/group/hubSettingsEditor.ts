import type {
  ModelSelection,
  ProjectAgentConfig,
  ProjectAgentConfigureInput,
  ProjectAgentOverview,
  ProjectId,
} from "@synara/contracts";
import { createStore, type StoreApi } from "zustand/vanilla";

import {
  buildGroupSettingsDraft,
  saveGroupSettings,
  type GroupSettingsDraft,
} from "./groupSettingsDialog.logic";

export type HubConfigTextField = "name" | "goal" | "libraryPath" | "libraryRemoteUrl";
export type HubTextField = HubConfigTextField | "instructions";

export interface HubInstructionsDocument {
  readonly content: string;
  readonly revision: number;
  readonly changedOnDisk: boolean;
}

export interface HubTextDraft {
  readonly value: string;
  readonly base: string;
  readonly saving: boolean;
  readonly error: string | null;
}

interface HubSettingsSource {
  readonly config: ProjectAgentConfig;
  readonly projectName: string;
  readonly defaultModelSelection: ModelSelection | null;
}

export interface HubSettingsEditorState {
  readonly source: HubSettingsSource | null;
  readonly instructions: HubInstructionsDocument | null;
  readonly pending: Partial<GroupSettingsDraft>;
  readonly text: Partial<Record<HubTextField, HubTextDraft>>;
  readonly savesInFlight: number;
  readonly error: string | null;
}

export interface HubSettingsEditorDeps {
  readonly projectId: ProjectId;
  readonly configure: (input: ProjectAgentConfigureInput) => Promise<ProjectAgentOverview>;
  readonly getOverview: () => Promise<ProjectAgentOverview>;
  readonly renameProject: (title: string, previousTitle: string) => Promise<void>;
  readonly projectRemoteName: () => string | undefined;
  readonly readInstructions: () => Promise<HubInstructionsDocument>;
  readonly writeInstructions: (input: {
    readonly content: string;
    readonly expectedRevision: number;
    readonly importExternal?: boolean;
  }) => Promise<HubInstructionsDocument>;
  readonly onSaved: (overview: ProjectAgentOverview) => void;
  readonly fallbackError: () => string;
}

type PersistOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "conflict" }
  | { readonly kind: "failed"; readonly error: string };

const SAVED: PersistOutcome = { kind: "saved" };
const MAX_SAVE_ATTEMPTS = 3;

function savedSettings(source: HubSettingsSource): GroupSettingsDraft {
  return buildGroupSettingsDraft(source);
}

export function savedHubText(state: HubSettingsEditorState, field: HubTextField): string {
  if (field === "instructions") return state.instructions?.content ?? "";
  return state.source ? savedSettings(state.source)[field] : "";
}

export function hubTextHasConflict(state: HubSettingsEditorState, field: HubTextField): boolean {
  const draft = state.text[field];
  if (!draft) return false;
  if (field === "instructions" && state.instructions?.changedOnDisk) return true;
  const saved = savedHubText(state, field);
  return saved !== draft.base && saved !== draft.value;
}

export function displayedHubSettings(state: HubSettingsEditorState): GroupSettingsDraft | null {
  return state.source ? { ...savedSettings(state.source), ...state.pending } : null;
}

export interface HubSettingsEditor extends Pick<
  StoreApi<HubSettingsEditorState>,
  "getState" | "getInitialState" | "subscribe"
> {
  readonly receive: (source: HubSettingsSource) => void;
  readonly receiveInstructions: (document: HubInstructionsDocument) => void;
  readonly change: (patch: Partial<GroupSettingsDraft>) => Promise<boolean>;
  readonly setText: (field: HubTextField, value: string) => void;
  readonly discardText: (field: HubTextField) => void;
  readonly saveText: (
    field: HubTextField,
    options?: { readonly replace?: boolean },
  ) => Promise<boolean>;
  readonly saveAllTextAndFindUnsaved: () => Promise<HubTextField | null>;
  readonly clearError: () => void;
}

export function createHubSettingsEditor(deps: HubSettingsEditorDeps): HubSettingsEditor {
  const store = createStore<HubSettingsEditorState>(() => ({
    source: null,
    instructions: null,
    pending: {},
    text: {},
    savesInFlight: 0,
    error: null,
  }));
  const { getState, setState } = store;
  let queue: Promise<unknown> = Promise.resolve();

  const enqueueOneSaveAtATime = (task: () => Promise<PersistOutcome>): Promise<PersistOutcome> => {
    setState((state) => ({ savesInFlight: state.savesInFlight + 1 }));
    const next = queue
      .then(task)
      .catch(
        (cause: unknown): PersistOutcome => ({
          kind: "failed",
          error: cause instanceof Error ? cause.message : deps.fallbackError(),
        }),
      )
      .then((outcome) => {
        setState((state) => ({ savesInFlight: state.savesInFlight - 1 }));
        return outcome;
      });
    queue = next;
    return next;
  };

  const receiveConfig = (config: ProjectAgentConfig) =>
    setState((state) =>
      state.source && config.revision >= state.source.config.revision
        ? { source: { ...state.source, config } }
        : state,
    );

  const updateText = (field: HubTextField, update: (draft: HubTextDraft) => HubTextDraft | null) =>
    setState((state) => {
      const draft = state.text[field];
      if (!draft) return state;
      const next = update(draft);
      const { [field]: _previous, ...rest } = state.text;
      return { text: next ? { ...rest, [field]: next } : rest };
    });

  const persistConfig = async (
    patch: Partial<GroupSettingsDraft>,
    guard?: { readonly field: HubConfigTextField; readonly base: string },
  ): Promise<PersistOutcome> => {
    let failure = deps.fallbackError();
    for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt += 1) {
      const source = getState().source;
      if (!source) return { kind: "failed", error: failure };
      const saved = savedSettings(source);
      if (guard && saved[guard.field] !== guard.base) return { kind: "conflict" };
      const result = await saveGroupSettings({
        projectId: deps.projectId,
        requestId: crypto.randomUUID(),
        mode: "edit",
        draft: { ...saved, ...patch },
        baseline: { draft: saved, config: source.config },
        expectedRevision: source.config.revision,
        projectRemoteName: deps.projectRemoteName(),
        configure: deps.configure,
        renameProject: async (title) => {
          await deps.renameProject(title, saved.name);
          setState((state) =>
            state.source ? { source: { ...state.source, projectName: title } } : state,
          );
        },
      });
      if (result.ok) {
        if (result.overview.config) receiveConfig(result.overview.config);
        deps.onSaved(result.overview);
        return SAVED;
      }
      failure = result.error;
      const latest = await deps.getOverview().catch(() => null);
      if (!latest?.config || latest.config.revision <= source.config.revision) break;
      receiveConfig(latest.config);
    }
    return { kind: "failed", error: failure };
  };

  const importOutsideEditIntoHistory = async (current: HubInstructionsDocument) =>
    (
      await deps.writeInstructions({
        content: current.content,
        expectedRevision: current.revision,
        importExternal: true,
      })
    ).revision;

  const persistInstructions = async (content: string, base: string): Promise<PersistOutcome> => {
    let failure = deps.fallbackError();
    for (let attempt = 0; attempt < MAX_SAVE_ATTEMPTS; attempt += 1) {
      const current = getState().instructions;
      if (!current) return { kind: "failed", error: failure };
      if (current.content !== base) return { kind: "conflict" };
      try {
        const expectedRevision = current.changedOnDisk
          ? await importOutsideEditIntoHistory(current)
          : current.revision;
        setState({ instructions: await deps.writeInstructions({ content, expectedRevision }) });
        return SAVED;
      } catch (cause) {
        failure = cause instanceof Error ? cause.message : failure;
      }
      const latest = await deps.readInstructions().catch(() => null);
      if (!latest) break;
      setState({ instructions: latest });
      if (latest.changedOnDisk) return { kind: "conflict" };
      if (latest.revision <= current.revision) break;
    }
    return { kind: "failed", error: failure };
  };

  const change: HubSettingsEditor["change"] = async (patch) => {
    setState((state) => ({ pending: { ...state.pending, ...patch }, error: null }));
    const outcome = await enqueueOneSaveAtATime(() => persistConfig(patch));
    setState((state) => ({
      pending: Object.fromEntries(
        Object.entries(state.pending).filter(
          ([key, value]) => patch[key as keyof GroupSettingsDraft] !== value,
        ),
      ),
      ...(outcome.kind === "failed" ? { error: outcome.error } : {}),
    }));
    return outcome.kind === "saved";
  };

  const setText: HubSettingsEditor["setText"] = (field, value) =>
    setState((state) => {
      const draft = state.text[field];
      const base = draft?.base ?? savedHubText(state, field);
      if (value === savedHubText(state, field) && !draft?.saving) {
        const { [field]: _reverted, ...text } = state.text;
        return { text };
      }
      return {
        text: {
          ...state.text,
          [field]: { value, base, saving: draft?.saving ?? false, error: null },
        },
      };
    });

  const saveText: HubSettingsEditor["saveText"] = async (field, options) => {
    if (!getState().text[field]) return true;
    const replace = options?.replace === true;
    if (replace) {
      updateText(field, (draft) => ({ ...draft, base: savedHubText(getState(), field) }));
    } else if (hubTextHasConflict(getState(), field)) {
      return false;
    }
    updateText(field, (draft) => ({ ...draft, saving: true, error: null }));
    let submitted: string | null = null;
    const outcome = await enqueueOneSaveAtATime(async () => {
      const draft = getState().text[field];
      if (!draft || draft.value === savedHubText(getState(), field)) return SAVED;
      submitted = draft.value;
      return field === "instructions"
        ? persistInstructions(draft.value, draft.base)
        : persistConfig({ [field]: draft.value }, { field, base: draft.base });
    });
    updateText(field, (draft) => {
      if (outcome.kind === "failed") return { ...draft, saving: false, error: outcome.error };
      if (outcome.kind === "conflict") return { ...draft, saving: false };
      const saved = savedHubText(getState(), field);
      return submitted === null || draft.value === submitted || draft.value === saved
        ? null
        : { ...draft, base: saved, saving: false, error: null };
    });
    return outcome.kind === "saved";
  };

  return {
    getState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe,
    receive: (source) =>
      setState((state) => ({
        source:
          state.source && state.source.config.revision > source.config.revision
            ? { ...source, config: state.source.config }
            : source,
      })),
    receiveInstructions: (document) =>
      setState((state) =>
        state.instructions && state.instructions.revision > document.revision
          ? state
          : { instructions: document },
      ),
    change,
    setText,
    discardText: (field) => updateText(field, () => null),
    saveText,
    saveAllTextAndFindUnsaved: async () => {
      const fields = Object.keys(getState().text) as HubTextField[];
      await Promise.all(fields.map((field) => saveText(field)));
      await queue;
      return (Object.keys(getState().text) as HubTextField[])[0] ?? null;
    },
    clearError: () => setState({ error: null }),
  };
}
