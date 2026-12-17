import type {
  ProviderInstanceId,
  ProviderKind,
  ProviderModelDescriptor,
  ThreadId,
} from "@synara/contracts";
import { useCallback, useEffect, useRef } from "react";

import type { ProviderOptions } from "../../providerModelOptions";
import { getComposerTraitSelection, planComposerEffortCycle } from "./composerTraits";
import { useComposerTraitCommit } from "./useComposerTraitCommit";

const EFFORT_PREVIEW_DURATION_MS = 1_500;

export function useComposerEffortCycle(input: {
  threadId: ThreadId;
  provider: ProviderKind;
  providerInstanceId: ProviderInstanceId;
  model: string;
  runtimeModel: ProviderModelDescriptor | undefined;
  modelOptions: ProviderOptions | undefined;
  prompt: string;
  onPreviewOpenChange: (open: boolean) => void;
}) {
  const {
    threadId,
    provider,
    providerInstanceId,
    model,
    runtimeModel,
    modelOptions,
    prompt,
    onPreviewOpenChange,
  } = input;
  const previewActiveRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const commitTrait = useComposerTraitCommit(input);

  const clearEffortPreviewTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    previewActiveRef.current = false;
  }, []);

  const dismissEffortPreview = useCallback(() => {
    const wasActive = previewActiveRef.current;
    clearEffortPreviewTimer();
    if (wasActive) {
      onPreviewOpenChange(false);
    }
  }, [clearEffortPreviewTimer, onPreviewOpenChange]);

  useEffect(() => {
    dismissEffortPreview();
    return () => {
      clearEffortPreviewTimer();
    };
  }, [
    threadId,
    provider,
    providerInstanceId,
    model,
    dismissEffortPreview,
    clearEffortPreviewTimer,
  ]);

  const cycleEffort = useCallback((): boolean => {
    const selection = getComposerTraitSelection(
      provider,
      model,
      prompt,
      modelOptions,
      runtimeModel,
    );
    const plan = planComposerEffortCycle({ provider, selection, prompt });
    if (!plan || plan.kind !== "options") return false;
    commitTrait(plan.patch);
    onPreviewOpenChange(true);
    previewActiveRef.current = true;
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(dismissEffortPreview, EFFORT_PREVIEW_DURATION_MS);
    return true;
  }, [
    provider,
    model,
    prompt,
    modelOptions,
    runtimeModel,
    commitTrait,
    dismissEffortPreview,
    onPreviewOpenChange,
  ]);

  return { cycleEffort, dismissEffortPreview, clearEffortPreviewTimer };
}
