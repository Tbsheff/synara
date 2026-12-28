import type { ProjectId } from "@synara/contracts";
import { useState } from "react";

import { SidePanelOverlay } from "~/components/chat/SidePanelOverlay";
import { HubIconButton } from "~/components/hub/HubIconButton";
import { useTranslation } from "~/i18n";
import { PanelCollapseIcon, PanelExpandIcon, XIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

import { LibraryBrowser } from "./LibraryBrowser";

export interface LibraryPanelProps {
  open: boolean;
  variant: "docked" | "floating";
  memberThreadIds?: readonly string[];
  projectId: ProjectId | null;
  onClose: () => void;
}

export function LibraryPanel({
  open,
  variant,
  projectId,
  memberThreadIds,
  onClose,
}: LibraryPanelProps) {
  const { t } = useTranslation();
  const [fullHeight, setFullHeight] = useState(false);
  return (
    <SidePanelOverlay
      open={open}
      variant={variant}
      className="left-0 items-end"
      cardClassName={cn(
        fullHeight ? "h-full w-[48rem] max-w-full" : "w-[22rem] max-w-full max-h-[85%]",
      )}
    >
      <LibraryBrowser
        open={open}
        projectId={projectId}
        memberThreadIds={memberThreadIds}
        headerTrailing={
          <>
            <HubIconButton
              label={fullHeight ? t("workspace:collapseLibrary") : t("workspace:expandLibrary")}
              tooltip={fullHeight ? t("workspace:collapse") : t("chat:generatedImage_expand")}
              onClick={() => setFullHeight(!fullHeight)}
            >
              {fullHeight ? <PanelCollapseIcon /> : <PanelExpandIcon />}
            </HubIconButton>
            <HubIconButton
              label={t("workspace:closeLibrary")}
              tooltip={t("common:app_close")}
              onClick={onClose}
            >
              <XIcon />
            </HubIconButton>
          </>
        }
      />
    </SidePanelOverlay>
  );
}
