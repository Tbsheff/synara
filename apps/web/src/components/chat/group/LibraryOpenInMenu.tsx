import { useQuery } from "@tanstack/react-query";

import { HubMenuSubPopup } from "~/components/hub/HubMenuPopup";
import { MenuItem, MenuSub, MenuSubTrigger } from "~/components/ui/menu";
import { useEditorLaunchers } from "~/hooks/useEditorLaunchers";
import { useTranslation } from "~/i18n";
import { serverConfigQueryOptions } from "~/lib/serverReactQuery";

export function LibraryOpenInMenu({ target }: { readonly target: string }) {
  const { t } = useTranslation();
  const config = useQuery(serverConfigQueryOptions()).data;
  const { options, openInEditor } = useEditorLaunchers({
    keybindings: config?.keybindings ?? [],
    availableEditors: config?.availableEditors ?? [],
    openInTarget: target,
  });
  const [only] = options;
  if (!only) return null;
  if (options.length === 1) {
    return (
      <MenuItem onClick={() => openInEditor(only.value)}>
        {t("chat:openIn", { value0: only.label })}
      </MenuItem>
    );
  }
  return (
    <MenuSub>
      <MenuSubTrigger>{t("chat:environment_openInEditorDefault")}</MenuSubTrigger>
      <HubMenuSubPopup>
        {options.map(({ label, Icon, value }) => (
          <MenuItem key={value} onClick={() => openInEditor(value)}>
            <Icon aria-hidden="true" />
            {label}
          </MenuItem>
        ))}
      </HubMenuSubPopup>
    </MenuSub>
  );
}
