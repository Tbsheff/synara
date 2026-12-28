import { createContext, type ReactNode } from "react";

export interface HubHeaderTabs {
  readonly identity: ReactNode;
  readonly tabActions: ReactNode;
  readonly onRename: () => void;
}

export const HubHeaderTabsContext = createContext<HubHeaderTabs | null>(null);
