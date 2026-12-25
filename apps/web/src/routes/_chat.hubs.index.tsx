import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAppSettings } from "../appSettings";
import { GROUPS_ON } from "../betaFeatures";
import { HubsPage } from "../components/HubsPage";
import { SplashScreen } from "../components/SplashScreen";
import { useNewChatDefault } from "../hooks/useNewChatDefault";
import { useTranslation } from "../i18n";
import { resolveDraftFallbackModelSelection } from "../lib/draftFallbackModelSelection";
import { isGroupContainerProject } from "../lib/groupProjects";
import { useMateProjectIds, withoutMateHubs } from "../mates/mateHubs";
import { useStore } from "../store";
import { useWorkspacePathsStore } from "../workspacePathsStore";

const WORKSPACE_PATHS_TIMEOUT_MS = 10_000;

function HubsIndexRouteView() {
  const { t } = useTranslation();
  const { settings: appSettings } = useAppSettings();
  const newChatDefault = useNewChatDefault(appSettings);
  const threadsHydrated = useStore((state) => state.threadsHydrated);
  const projects = useStore((state) => state.projects);
  const homeDir = useWorkspacePathsStore((state) => state.homeDir);
  const chatWorkspaceRoot = useWorkspacePathsStore((state) => state.chatWorkspaceRoot);
  const studioWorkspaceRoot = useWorkspacePathsStore((state) => state.studioWorkspaceRoot);
  const groupsWorkspaceRoot = useWorkspacePathsStore((state) => state.groupsWorkspaceRoot);
  const mateProjectIds = useMateProjectIds();

  const navigate = useNavigate();
  const groupsSectionVisible = appSettings.showGroupsSection;
  useEffect(() => {
    if (!groupsSectionVisible) {
      void navigate({ to: "/", replace: true });
    }
  }, [navigate, groupsSectionVisible]);

  const [pathsWaitTimedOut, setPathsWaitTimedOut] = useState(false);
  useEffect(() => {
    if (groupsWorkspaceRoot || pathsWaitTimedOut) {
      return;
    }
    const timer = window.setTimeout(() => setPathsWaitTimedOut(true), WORKSPACE_PATHS_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pathsWaitTimedOut, groupsWorkspaceRoot]);

  if (!groupsSectionVisible || mateProjectIds === null || !threadsHydrated) {
    return <SplashScreen />;
  }
  if (!groupsWorkspaceRoot) {
    return (
      <SplashScreen
        errorMessage={pathsWaitTimedOut ? t("workspace:hubsLoadingTooLong") : null}
        onRetry={pathsWaitTimedOut ? () => setPathsWaitTimedOut(false) : null}
      />
    );
  }

  const paths = { homeDir, chatWorkspaceRoot, studioWorkspaceRoot, groupsWorkspaceRoot };
  return (
    <HubsPage
      hubs={withoutMateHubs(projects, mateProjectIds).filter((project) =>
        isGroupContainerProject(project, paths),
      )}
      modelSelection={resolveDraftFallbackModelSelection({ projectDefault: null, newChatDefault })}
    />
  );
}

export const Route = createFileRoute("/_chat/hubs/")({
  beforeLoad: () => {
    if (!GROUPS_ON) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: HubsIndexRouteView,
});
