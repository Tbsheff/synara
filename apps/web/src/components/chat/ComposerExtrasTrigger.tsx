import { useTranslation } from "~/i18n";

import { AddPlusIcon, PlusIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { HubIconButton } from "../hub/HubIconButton";
import { Button } from "../ui/button";
import { COMPOSER_EXTRAS_TRIGGER_ATTRIBUTE } from "./ComposerExtrasPanel";
import { COMPOSER_ACTION_CIRCLE_CLASS_NAME } from "./composerPickerStyles";

export function ComposerExtrasTrigger(props: {
  open: boolean;
  appearance?: "default" | "hub";
  panelId: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();

  const triggerProps = {
    "aria-expanded": props.open,
    "aria-controls": props.open ? props.panelId : undefined,
    [COMPOSER_EXTRAS_TRIGGER_ATTRIBUTE]: "",
    onClick: props.onToggle,
  };

  if (props.appearance === "hub") {
    return (
      <HubIconButton
        {...triggerProps}
        type="button"
        label={t("workspace:models_add")}
        className={props.open ? "hub-composer-add-open" : undefined}
      >
        <AddPlusIcon aria-hidden="true" className="size-5!" />
      </HubIconButton>
    );
  }

  return (
    <Button
      size="icon-sm"
      variant="circle"
      className={cn(
        COMPOSER_ACTION_CIRCLE_CLASS_NAME,
        props.open && "bg-[var(--color-background-button-secondary-hover)]",
      )}
      aria-label={t("chat:composerExtras_extras")}
      {...triggerProps}
    >
      <PlusIcon aria-hidden="true" className="size-3.5" />
    </Button>
  );
}
