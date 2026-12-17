import {
  PROVIDER_DISPLAY_NAMES,
  type ModelSelection,
  type ProviderInstanceId,
  type ProviderKind,
} from "@synara/contracts";
import { getDefaultModel } from "@synara/shared/model";
import { createElement, useMemo, useState } from "react";

import { getProviderInstanceOptions, useAppSettings } from "~/appSettings";
import { ProviderAccountDot } from "~/components/ProviderAccountMark";
import { ProviderIcon } from "~/components/ProviderIcon";
import { useProviderModelCatalog } from "~/hooks/useProviderModelCatalog";
import { useProviderStatusesForLocalConfig } from "~/hooks/useProviderStatusesForLocalConfig";
import { useTranslation } from "~/i18n";
import { buildModelSelection } from "~/providerModelOptions";

import { availableMateEngineChoices } from "../editor/newMate.logic";
import type { MenuEntry } from "../kit/Menu";

const providerName = (provider: ProviderKind) => PROVIDER_DISPLAY_NAMES[provider] ?? provider;

export function engineLabel(selection: ModelSelection): string {
  return `${providerName(selection.provider)} · ${selection.model}`;
}

export function useEngineMenu({
  selection,
  onChange,
  withProviderIcons = false,
}: {
  readonly selection: ModelSelection;
  readonly onChange: (next: ModelSelection) => void;
  readonly withProviderIcons?: boolean;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const statuses = useProviderStatusesForLocalConfig();
  const [open, setOpen] = useState(false);
  const selectedInstanceId = (selection.instanceId ?? selection.provider) as ProviderInstanceId;
  const providerInstances = useMemo(() => getProviderInstanceOptions(settings), [settings]);
  const modelHintByProvider = useMemo(
    () => ({ [selection.provider]: selection.model }),
    [selection.model, selection.provider],
  );
  const catalog = useProviderModelCatalog({
    selectedProvider: selection.provider,
    selectedProviderInstanceId: selectedInstanceId,
    discoveryEnabled: open,
    modelHintByProvider,
    prefetchProviders: [selection.provider],
  });
  const choices = useMemo(
    () =>
      availableMateEngineChoices({
        statuses,
        providerInstances,
        hiddenProviders: settings.hiddenProviders,
        providerOrder: settings.providerOrder as ProviderKind[],
        current: { provider: selection.provider, instanceId: selection.instanceId },
      }),
    [
      providerInstances,
      selection.instanceId,
      selection.provider,
      settings.hiddenProviders,
      settings.providerOrder,
      statuses,
    ],
  );
  const activeChoice = choices.find(
    (choice) => choice.provider === selection.provider && choice.instanceId === selectedInstanceId,
  );
  const models =
    catalog.modelOptionsByProviderInstance[selectedInstanceId] ??
    catalog.modelOptionsByProvider[selection.provider] ??
    [];
  const current = models.find((model) => model.slug === selection.model);

  const items: MenuEntry[] = [
    { section: t("mates:engineSection") },
    ...choices.map((choice) => ({
      id: `engine:${choice.id}`,
      label: choice.label,
      ...(choice.disabledReason === "disabled"
        ? { detail: t("chat:disabled") }
        : choice.disabledReason === "unavailable"
          ? { detail: t("chat:providerModelPicker_unavailable") }
          : {}),
      ...(withProviderIcons
        ? {
            glyph: choice.accentColor
              ? createElement(
                  "span",
                  { className: "relative flex shrink-0" },
                  createElement(ProviderIcon, { provider: choice.provider, className: "size-4" }),
                  createElement(ProviderAccountDot, {
                    accentColor: choice.accentColor,
                    className: "absolute -top-0.5 -right-1 size-1.5",
                  }),
                )
              : createElement(ProviderIcon, { provider: choice.provider, className: "size-4" }),
          }
        : {}),
      checked: choice.provider === selection.provider && choice.instanceId === selectedInstanceId,
      disabled: choice.disabled,
      onSelect: () => {
        if (
          choice.disabled ||
          (choice.provider === selection.provider && choice.instanceId === selectedInstanceId)
        ) {
          return;
        }
        const model =
          (choice.provider === selection.provider ? selection.model : null) ??
          getDefaultModel(choice.provider) ??
          catalog.modelOptionsByProviderInstance[choice.instanceId]?.[0]?.slug ??
          catalog.modelOptionsByProvider[choice.provider]?.[0]?.slug;
        if (!model) return;
        onChange(
          buildModelSelection(choice.provider, model, undefined, {
            instanceId: choice.isDefault ? null : choice.instanceId,
          }),
        );
      },
    })),
    { section: t("mates:modelSection") },
    ...models.map((model) => ({
      id: `model:${model.slug}`,
      label: model.name,
      checked: model.slug === selection.model,
      onSelect: () => {
        if (model.slug === selection.model) return;
        onChange(
          buildModelSelection(selection.provider, model.slug, undefined, {
            instanceId: selection.instanceId ?? null,
          }),
        );
      },
    })),
    ...(current || models.length > 0
      ? []
      : [
          {
            id: `model:${selection.model}`,
            label: selection.model,
            checked: true,
            onSelect: () => undefined,
          },
        ]),
  ];
  return {
    items,
    setOpen,
    modelName: current?.name ?? selection.model,
    accountLabel: activeChoice?.accountLabel ?? null,
    accountAccentColor: activeChoice?.accentColor,
  };
}
