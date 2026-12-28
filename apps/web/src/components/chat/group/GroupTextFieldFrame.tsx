import type { FocusEvent, KeyboardEvent, ReactNode } from "react";

import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { CircleAlertIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

export interface HubTextAutosave {
  readonly edited: boolean;
  readonly saving: boolean;
  readonly conflict: boolean;
  readonly error: string | null;
  readonly save: () => void;
  readonly saveOnLeave: () => void;
  readonly discard: () => void;
}

export interface HubTextFieldControl {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly autosave: HubTextAutosave | null;
}

function focusLeft(event: FocusEvent<HTMLElement>): boolean {
  const field = event.currentTarget;
  const movedInside = event.relatedTarget instanceof Node && field.contains(event.relatedTarget);
  const onlyTheWindowLostFocus = field.contains(document.activeElement);
  return !movedInside && !onlyTheWindowLostFocus;
}

function submitsTextField(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return false;
  if (event.target instanceof HTMLInputElement) return true;
  return event.target instanceof HTMLTextAreaElement && (event.metaKey || event.ctrlKey);
}

export function GroupTextFieldFrame(props: {
  readonly control: HubTextFieldControl;
  readonly className?: string;
  readonly actionsClassName?: string;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const autosave = props.control.autosave;
  if (!autosave) return <div className={props.className}>{props.children}</div>;
  const { edited, saving, conflict, error } = autosave;
  const alertMessage = conflict ? t("workspace:hubTextChangedElsewhere") : error;
  return (
    <div
      className={props.className}
      onBlur={(event) => {
        if (edited && focusLeft(event)) autosave.saveOnLeave();
      }}
      onKeyDown={(event) => {
        if (!edited || !submitsTextField(event)) return;
        event.preventDefault();
        autosave.save();
      }}
    >
      {props.children}
      <DisclosureRegion open={edited}>
        <div className="space-y-2 pt-2">
          {alertMessage ? (
            <p
              className="flex items-start gap-1.5 text-hub-sm text-hub-danger text-pretty"
              role="alert"
            >
              <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{alertMessage}</span>
            </p>
          ) : null}
          <div
            className={cn("flex flex-wrap items-center gap-2", props.actionsClassName)}
            onPointerDown={(event) => event.preventDefault()}
          >
            <button
              type="button"
              className={HUB_PRIMARY_BUTTON_CLASS}
              disabled={saving}
              onClick={autosave.save}
            >
              {saving ? <Spinner className="size-3" aria-hidden /> : null}
              {saving ? t("common:saving") : t("workspace:scripts_saveChanges")}
            </button>
            <button
              type="button"
              className={HUB_SECONDARY_BUTTON_CLASS}
              disabled={saving}
              onClick={autosave.discard}
            >
              {t("workspace:hubTextDiscard")}
            </button>
          </div>
        </div>
      </DisclosureRegion>
    </div>
  );
}
