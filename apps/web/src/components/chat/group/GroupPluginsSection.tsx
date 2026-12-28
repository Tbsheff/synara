import { PluginLibrary } from "~/components/PluginLibrary";
import { useTranslation } from "~/i18n";

import "~/components/hub/settingsrest.css";

export function GroupPluginsSection(props: { readonly workspacePath: string }) {
  const { t } = useTranslation();

  return (
    <div className="hub-plugins flex flex-col gap-3">
      <p className="text-hub text-hub-ink-2">
        {t("workspace:pluginsAreDiscoveredFromThisHubSFolder")}
      </p>
      <PluginLibrary embedded cwd={props.workspacePath} />
    </div>
  );
}
