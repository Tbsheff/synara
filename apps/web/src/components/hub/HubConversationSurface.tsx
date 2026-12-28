import { createContext, useContext } from "react";

import "./hubConversation.css";

export type HubTranscriptVariant = "coordinator" | "thread";

export interface HubTranscript {
  readonly variant: HubTranscriptVariant;
  readonly colorKey: string;
}

export const HubTranscriptContext = createContext<HubTranscript | null>(null);

export const HubTranscriptVariantContext = createContext<HubTranscriptVariant | null>(null);

export function useHubTranscriptVariant(): HubTranscriptVariant | null {
  return useContext(HubTranscriptVariantContext);
}
