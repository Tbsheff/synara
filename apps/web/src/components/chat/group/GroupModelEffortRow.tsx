import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import type {
  ModelSelection,
  ProviderInstanceId,
  ProviderKind,
  ProviderModelDescriptor,
} from "@synara/contracts";

import {
  type AppSettings,
  getProviderInstanceOptions,
  resolveSelectableProviderInstanceId,
  useAppSettings,
} from "~/appSettings";
import { useProviderModelCatalog } from "~/hooks/useProviderModelCatalog";
import { useProviderStatusesForLocalConfig } from "~/hooks/useProviderStatusesForLocalConfig";
import { serverConfigQueryOptions } from "~/lib/serverReactQuery";
import { resolveProviderDiscoveryCwd } from "~/lib/providerDiscovery";
import {
  buildModelSelection,
  buildNextProviderOptions,
  buildProviderOptionPatch,
  type ProviderOptions,
} from "~/providerModelOptions";
import { appHistory } from "~/appNavigation";
import { HubMenuPopup, HubMenuSubPopup } from "~/components/hub/HubMenuPopup";
import {
  Menu,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { SelectItem } from "~/components/ui/select";
import {
  ProviderModelMenuItems,
  resolveProviderModelLabel,
  type ProviderModelPickerInstance,
} from "~/components/chat/ProviderModelPicker";
import { getComposerTraitSelection } from "~/components/chat/composerTraits";
import { resolveRuntimeModelDescriptor } from "~/components/chat/runtimeModelCapabilities";
import { ChevronDownIcon } from "~/lib/icons";

import {
  modelSelectionsEqual,
  resolveGroupModelCatalogPrefetchProviders,
} from "./groupSettingsDialog.logic";
import { HUB_SELECT_TRIGGER_CLASS, HubSelect, HubSettingsRow } from "./HubSettingsRow";
import { useTranslation } from "~/i18n";

function useGroupModelCatalog(input: {
  readonly selection: ModelSelection;
  readonly selectedProviderInstanceId: ProviderInstanceId;
  readonly projectCwd: string;
  readonly pickerOpen: boolean;
}) {
  const serverConfigQuery = useQuery(serverConfigQueryOptions());
  return useProviderModelCatalog({
    selectedProvider: input.selection.provider,
    selectedProviderInstanceId: input.selectedProviderInstanceId,
    discoveryEnabled: input.pickerOpen,
    prefetchProviders: resolveGroupModelCatalogPrefetchProviders(
      input.pickerOpen,
      input.selection.provider,
    ),
    cwd: resolveProviderDiscoveryCwd({
      activeThreadWorktreePath: null,
      activeProjectCwd: input.projectCwd.length > 0 ? input.projectCwd : null,
      serverCwd: serverConfigQuery.data?.cwd ?? null,
    }),
    modelHintByProvider: { [input.selection.provider]: input.selection.model },
  });
}

function carryEffortOverride(input: {
  readonly current: ModelSelection;
  readonly currentRuntimeModel: ProviderModelDescriptor | undefined;
  readonly provider: ProviderKind;
  readonly model: string;
  readonly runtimeModel: ProviderModelDescriptor | undefined;
}): ProviderOptions | undefined {
  const options = input.current.options;
  if (options === undefined) return undefined;
  const optionId = getComposerTraitSelection(
    input.current.provider,
    input.current.model,
    "",
    options,
    input.currentRuntimeModel,
  ).primarySelectDescriptor?.id;
  if (optionId === undefined) return undefined;
  const value = (options as Record<string, unknown>)[optionId];
  if (typeof value !== "string") return undefined;
  const nextTraits = getComposerTraitSelection(
    input.provider,
    input.model,
    "",
    undefined,
    input.runtimeModel,
  );
  if (
    nextTraits.primarySelectDescriptor?.id !== optionId ||
    !nextTraits.effortLevels.some((option) => option.value === value)
  ) {
    return undefined;
  }
  return buildNextProviderOptions(
    input.provider,
    undefined,
    buildProviderOptionPatch(input.provider, optionId, value),
  );
}

function useSelectionProviderInstanceId(
  settings: AppSettings,
  selection: ModelSelection,
): ProviderInstanceId {
  return useMemo(
    () => resolveSelectableProviderInstanceId(settings, selection.provider, selection.instanceId),
    [settings, selection.instanceId, selection.provider],
  );
}

function resolveEffort(
  selection: ModelSelection,
  runtimeModel: ProviderModelDescriptor | undefined,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const traits = getComposerTraitSelection(
    selection.provider,
    selection.model,
    "",
    selection.options ?? undefined,
    runtimeModel,
    t,
  );
  const optionId = traits.primarySelectDescriptor?.id ?? null;
  const promptInjectedValues = new Set(traits.promptInjectedValues);
  const options = traits.effortLevels.filter((option) => !promptInjectedValues.has(option.value));
  if (optionId === null || options.length === 0) return null;
  const current = traits.effort ?? options[0]!.value;
  return {
    optionId,
    options,
    current,
    currentLabel: options.find((option) => option.value === current)?.label ?? current,
    hasOverride: selection.options !== undefined && optionId in selection.options,
  };
}

function withProviderOptions(
  selection: ModelSelection,
  options: ProviderOptions | undefined,
): ModelSelection {
  return buildModelSelection(
    selection.provider,
    selection.model,
    options,
    "supportsAutoMode" in selection ? selection.supportsAutoMode : undefined,
    { instanceId: selection.instanceId },
  );
}

function withEffort(selection: ModelSelection, optionId: string, value: string): ModelSelection {
  return withProviderOptions(
    selection,
    buildNextProviderOptions(
      selection.provider,
      selection.options ?? undefined,
      buildProviderOptionPatch(selection.provider, optionId, value),
    ),
  );
}

function withoutEffort(selection: ModelSelection, optionId: string): ModelSelection {
  const nextOptions = { ...(selection.options as Record<string, unknown> | undefined) };
  delete nextOptions[optionId];
  return withProviderOptions(
    selection,
    Object.keys(nextOptions).length > 0 ? (nextOptions as ProviderOptions) : undefined,
  );
}

function modelTriggerLabel(input: {
  readonly modelLabel: string;
  readonly provider: ProviderKind;
  readonly instanceId: ProviderInstanceId;
  readonly instances: ReadonlyArray<ProviderModelPickerInstance>;
  readonly t: ReturnType<typeof useTranslation>["t"];
}): string {
  const account = input.instances.find(
    (instance) => instance.provider === input.provider && instance.instanceId === input.instanceId,
  );
  if (!account) {
    return input.t("common:symbol9", {
      value0: input.t("settings:missingAccount"),
      value1: input.modelLabel,
    });
  }
  const hasSiblings = input.instances.some(
    (instance) =>
      instance.enabled &&
      instance.provider === account.provider &&
      instance.instanceId !== account.instanceId,
  );
  return hasSiblings || !account.isDefault
    ? input.t("common:symbol9", { value0: account.label, value1: input.modelLabel })
    : input.modelLabel;
}

function UseDefaultLink({ onClick }: { readonly onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="hub-focus cursor-pointer rounded-[2px] text-hub text-hub-ink-2 underline decoration-hub-ink-3 underline-offset-[3px] outline-none hover:decoration-hub-ink-2"
      onClick={onClick}
    >
      {t("workspace:useDefault")}
    </button>
  );
}

function rowLabel(title: string, onUseDefault: (() => void) | null) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {title}
      {onUseDefault ? <UseDefaultLink onClick={onUseDefault} /> : null}
    </span>
  );
}

export function GroupModelRow(props: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly selection: ModelSelection;
  readonly defaultSelection: ModelSelection | null;
  readonly projectCwd: string;
  readonly showEffort?: boolean | undefined;
  readonly onChange: (next: ModelSelection) => void;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const providerStatuses = useProviderStatusesForLocalConfig();
  const [pickerOpen, setPickerOpen] = useState(false);
  const providerInstances = useMemo(() => getProviderInstanceOptions(settings), [settings]);
  const selectedProviderInstanceId = useSelectionProviderInstanceId(settings, props.selection);
  const {
    modelOptionsByProvider,
    modelOptionsByProviderInstance,
    loadingModelProviders,
    discoveryErrorsByProvider,
    runtimeModelsByProvider,
    runtimeModelsByProviderInstance,
  } = useGroupModelCatalog({
    selection: props.selection,
    selectedProviderInstanceId,
    projectCwd: props.projectCwd,
    pickerOpen,
  });
  useEffect(() => {
    if (!pickerOpen) return;
    return appHistory.subscribe(() => setPickerOpen(false));
  }, [pickerOpen]);

  const currentRuntimeModel = resolveRuntimeModelDescriptor({
    provider: props.selection.provider,
    model: props.selection.model,
    runtimeModels: runtimeModelsByProvider[props.selection.provider],
  });
  const effort = props.showEffort ? resolveEffort(props.selection, currentRuntimeModel, t) : null;
  const label = modelTriggerLabel({
    modelLabel: resolveProviderModelLabel({
      provider: props.selection.provider,
      lockedProvider: null,
      model: props.selection.model,
      modelOptionsByProvider,
      modelOptionsByProviderInstance,
      selectedProviderInstanceId,
    }),
    provider: props.selection.provider,
    instanceId: selectedProviderInstanceId,
    instances: providerInstances,
    t,
  });

  const fallback = props.defaultSelection;
  let useDefault: (() => void) | null = null;
  if (fallback && !modelSelectionsEqual(props.selection, fallback)) {
    useDefault = () => props.onChange(fallback);
  } else if (!fallback && effort?.hasOverride) {
    useDefault = () => props.onChange(withoutEffort(props.selection, effort.optionId));
  }

  return (
    <HubSettingsRow label={rowLabel(props.title, useDefault)} description={props.description}>
      <Menu open={pickerOpen} onOpenChange={setPickerOpen}>
        <MenuTrigger
          render={
            <button
              type="button"
              aria-label={[props.title, label, effort?.currentLabel].filter(Boolean).join(" ")}
              className={HUB_SELECT_TRIGGER_CLASS}
            />
          }
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="truncate">{label}</span>
            {effort ? <span className="shrink-0 text-hub-ink-2">{effort.currentLabel}</span> : null}
          </span>
          <span className="grid size-5 shrink-0 place-items-center text-hub-ink-2">
            <ChevronDownIcon className="size-4" aria-hidden />
          </span>
        </MenuTrigger>
        <HubMenuPopup align="end" className={props.showEffort ? "w-64" : "w-68"}>
          <ProviderModelMenuItems
            subPopupClassName="hub-menu"
            provider={props.selection.provider}
            model={props.selection.model}
            lockedProvider={null}
            providers={providerStatuses}
            modelOptionsByProvider={modelOptionsByProvider}
            modelOptionsByProviderInstance={modelOptionsByProviderInstance}
            providerInstances={providerInstances}
            selectedProviderInstanceId={selectedProviderInstanceId}
            loadingModelProviders={loadingModelProviders}
            discoveryErrorsByProvider={discoveryErrorsByProvider}
            hiddenProviders={settings.hiddenProviders}
            providerOrder={settings.providerOrder}
            onAfterSelection={() => setPickerOpen(false)}
            onProviderModelChange={(provider, model, instanceId) => {
              const runtimeModel = resolveRuntimeModelDescriptor({
                provider,
                model,
                runtimeModels:
                  runtimeModelsByProviderInstance[instanceId ?? provider] ??
                  ((instanceId ?? provider) === selectedProviderInstanceId
                    ? runtimeModelsByProvider[provider]
                    : undefined),
              });
              const options = carryEffortOverride({
                current: props.selection,
                currentRuntimeModel,
                provider,
                model,
                runtimeModel,
              });
              props.onChange(
                buildModelSelection(provider, model, options, runtimeModel?.supportsAutoMode, {
                  instanceId: instanceId ?? provider,
                }),
              );
            }}
          />
          {effort ? (
            <>
              <MenuSeparator />
              <MenuSub>
                <MenuSubTrigger>
                  <span className="flex-1">{t("workspace:hubSettingsEffort")}</span>
                  <span className="text-hub-ink-2">{effort.currentLabel}</span>
                </MenuSubTrigger>
                <HubMenuSubPopup className="w-80 [&_[data-slot=menu-radio-item]_svg]:text-hub-accent">
                  <p className="px-2.5 py-1.5 text-hub-sm text-hub-ink-2">
                    {t("workspace:hubSettingsEffortNote")}
                  </p>
                  <MenuRadioGroup
                    value={effort.current}
                    onValueChange={(value) => {
                      props.onChange(withEffort(props.selection, effort.optionId, String(value)));
                      setPickerOpen(false);
                    }}
                  >
                    {effort.options.map((option) => (
                      <MenuRadioItem key={option.value} value={option.value}>
                        {option.label}
                        {option.isDefault ? (
                          <span className="ms-2 rounded-full bg-hub-field px-1.5 text-hub-xs font-medium text-hub-ink-2">
                            {t("workspace:hubSettingsEffortRecommended")}
                          </span>
                        ) : null}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </HubMenuSubPopup>
              </MenuSub>
            </>
          ) : null}
        </HubMenuPopup>
      </Menu>
    </HubSettingsRow>
  );
}

export function GroupEffortRow(props: {
  readonly title: string;
  readonly description: string;
  readonly selection: ModelSelection;
  readonly projectCwd: string;
  readonly onChange: (next: ModelSelection) => void;
}) {
  const { t } = useTranslation();

  const { settings } = useAppSettings();
  const selectedProviderInstanceId = useSelectionProviderInstanceId(settings, props.selection);
  const { runtimeModelsByProvider, selectedProviderModelsLoading } = useGroupModelCatalog({
    selection: props.selection,
    selectedProviderInstanceId,
    projectCwd: props.projectCwd,
    pickerOpen: false,
  });
  const effort = resolveEffort(
    props.selection,
    resolveRuntimeModelDescriptor({
      provider: props.selection.provider,
      model: props.selection.model,
      runtimeModels: runtimeModelsByProvider[props.selection.provider],
    }),
    t,
  );

  if (effort === null) {
    return (
      <HubSettingsRow
        label={props.title}
        description={
          selectedProviderModelsLoading
            ? t("workspace:checkingEffortSupport")
            : t("workspace:notAvailableFor", { value0: props.selection.model })
        }
      />
    );
  }

  return (
    <HubSettingsRow
      label={rowLabel(
        props.title,
        effort.hasOverride
          ? () => props.onChange(withoutEffort(props.selection, effort.optionId))
          : null,
      )}
      description={props.description}
    >
      <HubSelect
        value={effort.current}
        ariaLabel={props.title}
        valueContent={effort.currentLabel}
        onValueChange={(value) =>
          props.onChange(withEffort(props.selection, effort.optionId, value))
        }
      >
        {effort.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </HubSelect>
    </HubSettingsRow>
  );
}
