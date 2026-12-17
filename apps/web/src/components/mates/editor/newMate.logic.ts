import {
  PROVIDER_DISPLAY_NAMES,
  type ProjectId,
  type ProviderInstanceId,
  type ProviderKind,
} from "@synara/contracts";

import { providerAccountQualifiedLabel } from "~/lib/providerInstancePresentation";
import { compareProvidersByOrder, isProviderKind } from "~/providerOrdering";

import { mateEditorIssue, type MateEditorForm, type MateEditorIssue } from "./mateEditor.logic";

interface ProviderStatusLike {
  readonly provider: string;
  readonly driver?: string | undefined;
  readonly instanceId?: string | undefined;
  readonly displayName?: string | undefined;
  readonly available: boolean;
  readonly enabled?: boolean | undefined;
}

export interface MateEngineInstanceLike {
  readonly instanceId: ProviderInstanceId;
  readonly provider: ProviderKind;
  readonly label: string;
  readonly accentColor?: string | undefined;
  readonly enabled: boolean;
  readonly isDefault: boolean;
}

export interface MateEngineChoice {
  readonly id: string;
  readonly provider: ProviderKind;
  readonly instanceId: ProviderInstanceId;
  readonly label: string;
  readonly accountLabel: string | null;
  readonly accentColor?: string | undefined;
  readonly isDefault: boolean;
  readonly disabled: boolean;
  readonly disabledReason?: "disabled" | "unavailable" | undefined;
}

const kindOf = (status: ProviderStatusLike) => status.driver ?? status.provider;

const instanceIdOf = (status: ProviderStatusLike) =>
  (status.instanceId ?? status.provider) as ProviderInstanceId;

const providerLabelOf = (provider: ProviderKind) => PROVIDER_DISPLAY_NAMES[provider] ?? provider;

export function availableMateProviders(input: {
  readonly statuses: ReadonlyArray<ProviderStatusLike>;
  readonly hiddenProviders: ReadonlyArray<string>;
  readonly providerOrder: ReadonlyArray<ProviderKind>;
  readonly include?: ProviderKind | undefined;
}): ProviderKind[] {
  const hidden = new Set(input.hiddenProviders);
  const available = new Set<ProviderKind>();
  for (const status of input.statuses) {
    const kind = kindOf(status);
    if (
      !isProviderKind(kind) ||
      hidden.has(kind) ||
      status.enabled === false ||
      !status.available
    ) {
      continue;
    }
    available.add(kind);
  }
  if (input.include !== undefined) available.add(input.include);
  return [...available].toSorted((left, right) =>
    compareProvidersByOrder(input.providerOrder, left, right),
  );
}

function indexProviderStatuses(
  statuses: ReadonlyArray<ProviderStatusLike>,
): Map<string, ProviderStatusLike> {
  const statusByKey = new Map<string, ProviderStatusLike>();
  for (const status of statuses) {
    const kind = kindOf(status);
    if (!isProviderKind(kind)) continue;
    statusByKey.set(`${kind}:${instanceIdOf(status)}`, status);
  }
  return statusByKey;
}

function collectCandidateMateInstances(
  statuses: ReadonlyArray<ProviderStatusLike>,
  providerInstances: ReadonlyArray<MateEngineInstanceLike>,
): Map<string, MateEngineInstanceLike> {
  const candidateInstances = new Map<string, MateEngineInstanceLike>();
  for (const instance of providerInstances) {
    candidateInstances.set(`${instance.provider}:${instance.instanceId}`, instance);
  }
  for (const status of statuses) {
    const kind = kindOf(status);
    if (!isProviderKind(kind)) continue;
    const instanceId = instanceIdOf(status);
    const key = `${kind}:${instanceId}`;
    if (candidateInstances.has(key)) continue;
    candidateInstances.set(key, {
      instanceId,
      provider: kind,
      label:
        status.displayName?.trim() || (instanceId === kind ? providerLabelOf(kind) : instanceId),
      enabled: status.enabled !== false,
      isDefault: instanceId === kind,
    });
  }
  return candidateInstances;
}

function toUsableMateEngineChoice(
  instance: MateEngineInstanceLike,
  hasSiblings: boolean,
): MateEngineChoice {
  const providerLabel = providerLabelOf(instance.provider);
  const qualify = hasSiblings || !instance.isDefault;
  return {
    id: `${instance.provider}:${instance.instanceId}`,
    provider: instance.provider,
    instanceId: instance.instanceId,
    label: qualify ? providerAccountQualifiedLabel(providerLabel, instance.label) : providerLabel,
    accountLabel: qualify ? instance.label : null,
    ...(instance.accentColor ? { accentColor: instance.accentColor } : {}),
    isDefault: instance.isDefault,
    disabled: false,
  };
}

function toCurrentFallbackChoice(
  current: {
    readonly provider: ProviderKind;
    readonly instanceId?: ProviderInstanceId | undefined;
  },
  candidateInstances: ReadonlyMap<string, MateEngineInstanceLike>,
  statusByKey: ReadonlyMap<string, ProviderStatusLike>,
): MateEngineChoice {
  const currentInstanceId = (current.instanceId ?? current.provider) as ProviderInstanceId;
  const currentKey = `${current.provider}:${currentInstanceId}`;
  const configured = candidateInstances.get(currentKey);
  const status = statusByKey.get(currentKey);
  const isDefault = configured ? configured.isDefault : currentInstanceId === current.provider;
  const providerLabel = providerLabelOf(current.provider);
  const rawLabel =
    configured?.label ??
    status?.displayName?.trim() ??
    (isDefault ? providerLabel : currentInstanceId);
  const isDisabled = configured?.enabled === false || status?.enabled === false;
  const isUnavailable = !isDisabled && status !== undefined && !status.available;
  const disabledReason = isDisabled ? "disabled" : isUnavailable ? "unavailable" : undefined;
  return {
    id: currentKey,
    provider: current.provider,
    instanceId: currentInstanceId,
    label: isDefault ? providerLabel : providerAccountQualifiedLabel(providerLabel, rawLabel),
    accountLabel: isDefault ? null : rawLabel,
    ...(configured?.accentColor ? { accentColor: configured.accentColor } : {}),
    isDefault,
    disabled: isDisabled || isUnavailable,
    ...(disabledReason ? { disabledReason } : {}),
  };
}

function compareMateEngineChoices(
  providerOrder: ReadonlyArray<ProviderKind>,
  left: MateEngineChoice,
  right: MateEngineChoice,
): number {
  const providerDelta = compareProvidersByOrder(providerOrder, left.provider, right.provider);
  if (providerDelta !== 0) return providerDelta;
  if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
  return left.label.localeCompare(right.label);
}

export function availableMateEngineChoices(input: {
  readonly statuses: ReadonlyArray<ProviderStatusLike>;
  readonly providerInstances: ReadonlyArray<MateEngineInstanceLike>;
  readonly hiddenProviders: ReadonlyArray<string>;
  readonly providerOrder: ReadonlyArray<ProviderKind>;
  readonly current?: {
    readonly provider: ProviderKind;
    readonly instanceId?: ProviderInstanceId | undefined;
  };
}): MateEngineChoice[] {
  const hidden = new Set(input.hiddenProviders);
  const statusByKey = indexProviderStatuses(input.statuses);
  const candidateInstances = collectCandidateMateInstances(input.statuses, input.providerInstances);

  const usableInstances = [...candidateInstances.values()].filter((instance) => {
    if (hidden.has(instance.provider) || !instance.enabled) return false;
    const status = statusByKey.get(`${instance.provider}:${instance.instanceId}`);
    return status !== undefined && status.enabled !== false && status.available;
  });

  const enabledCountByProvider = new Map<ProviderKind, number>();
  for (const instance of usableInstances) {
    enabledCountByProvider.set(
      instance.provider,
      (enabledCountByProvider.get(instance.provider) ?? 0) + 1,
    );
  }

  const choices = usableInstances.map((instance) =>
    toUsableMateEngineChoice(instance, (enabledCountByProvider.get(instance.provider) ?? 0) > 1),
  );

  if (input.current) {
    const currentChoice = toCurrentFallbackChoice(input.current, candidateInstances, statusByKey);
    if (!choices.some((choice) => choice.id === currentChoice.id)) {
      choices.push(currentChoice);
    }
  }

  return choices.toSorted((left, right) =>
    compareMateEngineChoices(input.providerOrder, left, right),
  );
}

export function newMateEngineProvider(input: {
  readonly preferred: ProviderKind;
  readonly statuses: ReadonlyArray<ProviderStatusLike>;
  readonly hiddenProviders: ReadonlyArray<string>;
  readonly providerOrder: ReadonlyArray<ProviderKind>;
  readonly hasDefaultModel: (provider: ProviderKind) => boolean;
}): ProviderKind {
  const hidden = new Set(input.hiddenProviders);
  const preferred = input.statuses.filter((status) => kindOf(status) === input.preferred);
  if (
    preferred.length === 0 ||
    (!hidden.has(input.preferred) &&
      preferred.some((status) => status.enabled !== false && status.available))
  ) {
    return input.preferred;
  }
  return availableMateProviders(input).find(input.hasDefaultModel) ?? input.preferred;
}

export type NewMateStep = "computer" | "mate";

export function newMateSteps(chooseComputer: boolean): readonly NewMateStep[] {
  return chooseComputer ? ["computer", "mate"] : ["mate"];
}

export function newMateStepIssue(step: NewMateStep, form: MateEditorForm): MateEditorIssue | null {
  return step === "computer" ? null : mateEditorIssue(form);
}

export type MateIdentity = Pick<MateEditorForm, "name" | "role" | "mascot" | "instructions">;

export function mateIdentity(source: MateIdentity): MateIdentity {
  return {
    name: source.name,
    role: source.role,
    mascot: source.mascot,
    instructions: source.instructions,
  };
}

const sameIdentityValue = (left: MateIdentity, right: MateIdentity, key: keyof MateIdentity) =>
  key === "mascot"
    ? left.mascot.shape === right.mascot.shape && left.mascot.color === right.mascot.color
    : left[key] === right[key];

export function fillMateIdentity<Form extends MateIdentity>(
  form: Form,
  filled: MateIdentity,
  next: MateIdentity,
): { readonly form: Form; readonly filled: MateIdentity } {
  const changed = (key: keyof MateIdentity) => !sameIdentityValue(form, filled, key);
  const pick = <Key extends keyof MateIdentity>(key: Key, kept: MateIdentity): MateIdentity[Key] =>
    changed(key) ? kept[key] : next[key];
  const fill = (kept: MateIdentity): MateIdentity => ({
    name: pick("name", kept),
    role: pick("role", kept),
    mascot: pick("mascot", kept),
    instructions: pick("instructions", kept),
  });
  return { form: { ...form, ...fill(form) }, filled: fill(filled) };
}

export function projectsSummary<Project extends { readonly id: string }>(
  form: Pick<MateEditorForm, "scopeMode" | "projectIds">,
  projects: readonly Project[],
): { readonly all: true } | { readonly all: false; readonly chosen: readonly Project[] } {
  if (form.scopeMode === "all") return { all: true };
  const ids = new Set<string>(form.projectIds);
  return { all: false, chosen: projects.filter((project) => ids.has(project.id)) };
}

export function toggleMateProject(
  form: Pick<MateEditorForm, "scopeMode" | "projectIds">,
  projectId: ProjectId,
): Pick<MateEditorForm, "scopeMode" | "projectIds"> {
  if (form.scopeMode === "all") return { scopeMode: "chosen", projectIds: [projectId] };
  return {
    scopeMode: "chosen",
    projectIds: form.projectIds.includes(projectId)
      ? form.projectIds.filter((id) => id !== projectId)
      : [...form.projectIds, projectId],
  };
}

export function chooseAllProjects(): Pick<MateEditorForm, "scopeMode" | "projectIds"> {
  return { scopeMode: "all", projectIds: [] };
}
