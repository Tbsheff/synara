import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";

import { GroupAutoContinueRow } from "./GroupAutoContinueRow";
import { GroupEnvironmentSection } from "./GroupEnvironmentSection";
import { GroupGeneralSection } from "./GroupGeneralSection";
import { GroupInstructionsSection } from "./GroupInstructionsSection";
import { GroupArchiveSection, GroupLifecycleSection } from "./GroupLifecycleSection";
import { GroupMemorySection } from "./GroupMemorySection";
import { GroupNotificationsSection } from "./GroupNotificationsSection";
import { GroupPluginsSection } from "./GroupPluginsSection";
import type { HubTextFieldControl } from "./GroupTextFieldFrame";
import { GroupUsageSection } from "./GroupUsageSection";
import type { GroupSettingsDraft, GroupSettingsSection } from "./groupSettingsDialog.logic";
import type { HubTextField } from "./hubSettingsEditor";

export function GroupSettingsSectionContent(props: {
  readonly section: GroupSettingsSection;
  readonly onboarding: boolean;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly workspacePath: string;
  readonly defaultModelSelection: ModelSelection | null;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly values: GroupSettingsDraft;
  readonly textField: (field: HubTextField) => HubTextFieldControl;
  readonly instructionsLoading: boolean;
  readonly instructionsError: string | null;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved?: (() => void) | undefined;
  readonly onDeleted: () => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const {
    agent,
    onboarding,
    onChange,
    onSettingSaved,
    projectId,
    textField,
    values,
    workspacePath,
  } = props;
  switch (props.section) {
    case "general":
      return (
        <GroupGeneralSection
          draft={values}
          defaultModelSelection={props.defaultModelSelection}
          projectCwd={workspacePath}
          name={textField("name")}
          instructions={
            <GroupInstructionsSection
              control={textField("instructions")}
              loading={props.instructionsLoading}
              loadError={props.instructionsError}
            />
          }
          autoContinue={
            onboarding ? null : (
              <GroupAutoContinueRow projectId={projectId} onSaved={onSettingSaved} />
            )
          }
          archive={
            onboarding ? null : (
              <GroupArchiveSection
                agent={agent}
                projectName={props.projectName}
                onDeleted={props.onDeleted}
              />
            )
          }
          onChange={onChange}
          onSettingSaved={onSettingSaved}
        />
      );
    case "notifications":
      return <GroupNotificationsSection projectId={projectId} onSaved={onSettingSaved} />;
    case "memory":
      return (
        <GroupMemorySection
          projectId={projectId}
          configured={!onboarding}
          draft={values}
          agent={agent}
          goal={textField("goal")}
          onChange={onChange}
          onSettingSaved={onSettingSaved}
        />
      );
    case "environment":
      return (
        <GroupEnvironmentSection
          workspacePath={workspacePath}
          draft={values}
          agent={agent}
          libraryPath={textField("libraryPath")}
          libraryRemoteUrl={textField("libraryRemoteUrl")}
          onChange={onChange}
          onSettingSaved={onSettingSaved}
        />
      );
    case "usage":
      return <GroupUsageSection projectId={projectId} onOpenThread={props.onOpenThread} />;
    case "advanced":
      return (
        <GroupLifecycleSection
          agent={agent}
          projectName={props.projectName}
          onDeleted={props.onDeleted}
        />
      );
    case "plugins":
      return <GroupPluginsSection workspacePath={workspacePath} />;
  }
}
