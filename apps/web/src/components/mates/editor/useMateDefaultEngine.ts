import type { ModelSelection, ProviderKind } from "@synara/contracts";
import { economyModelSlug } from "@synara/shared/mates";
import { getDefaultModel } from "@synara/shared/model";
import { useMemo } from "react";

import {
  getProviderInstanceOptions,
  resolveSelectableProviderInstanceId,
  useAppSettings,
} from "~/appSettings";
import { useNewChatDefault } from "~/hooks/useNewChatDefault";
import { useProviderModelCatalog } from "~/hooks/useProviderModelCatalog";
import { useProviderStatusesForLocalConfig } from "~/hooks/useProviderStatusesForLocalConfig";
import { resolveDraftFallbackModelSelection } from "~/lib/draftFallbackModelSelection";
import { buildModelSelection } from "~/providerModelOptions";

import { newMateEngineProvider } from "./newMate.logic";

export function useMateDefaultEngine(): ModelSelection {
  const { settings } = useAppSettings();
  const newChatDefault = useNewChatDefault(settings);
  const statuses = useProviderStatusesForLocalConfig();
  const fallback = useMemo(() => {
    const preferred = resolveDraftFallbackModelSelection({ projectDefault: null, newChatDefault });
    const provider = newMateEngineProvider({
      preferred: preferred.provider,
      statuses,
      hiddenProviders: settings.hiddenProviders,
      providerOrder: settings.providerOrder as ProviderKind[],
      hasDefaultModel: (candidate) => getDefaultModel(candidate) != null,
    });
    const model = provider === preferred.provider ? null : getDefaultModel(provider);
    const resolvedInstanceId = resolveSelectableProviderInstanceId(
      settings,
      provider,
      provider === preferred.provider ? preferred.instanceId : undefined,
    );
    const configuredInstance = getProviderInstanceOptions(settings).find(
      (instance) => instance.provider === provider && instance.instanceId === resolvedInstanceId,
    );
    const instanceId =
      configuredInstance && !configuredInstance.isDefault ? configuredInstance.instanceId : null;
    return model
      ? buildModelSelection(provider, model, undefined, { instanceId })
      : instanceId && preferred.instanceId !== instanceId
        ? buildModelSelection(preferred.provider, preferred.model, undefined, { instanceId })
        : preferred;
  }, [newChatDefault, settings, statuses]);
  const prefetchProviders = useMemo(() => [fallback.provider], [fallback.provider]);
  const modelHintByProvider = useMemo(
    () => ({ [fallback.provider]: fallback.model }),
    [fallback.provider, fallback.model],
  );
  const { modelOptionsByProvider, modelOptionsByProviderInstance } = useProviderModelCatalog({
    selectedProvider: fallback.provider,
    selectedProviderInstanceId: fallback.instanceId ?? fallback.provider,
    discoveryEnabled: false,
    prefetchProviders,
    modelHintByProvider,
  });
  const options =
    modelOptionsByProviderInstance[fallback.instanceId ?? fallback.provider] ??
    modelOptionsByProvider[fallback.provider];
  return useMemo(() => {
    const slug = economyModelSlug(
      fallback.provider,
      (options ?? []).map((option) => option.slug),
    );
    return slug
      ? buildModelSelection(fallback.provider, slug, undefined, {
          instanceId: fallback.instanceId ?? null,
        })
      : fallback;
  }, [fallback, options]);
}
