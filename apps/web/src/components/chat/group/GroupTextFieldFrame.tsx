import type { FocusEvent, KeyboardEvent, ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { DisclosureRegion } from "~/components/ui/DisclosureRegion";
import { useTranslation } from "~/i18n";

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

function submitsSingleLineField(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.key === "Enter" &&
    !event.nativeEvent.isComposing &&
    event.target instanceof HTMLInputElement
  );
}

export function GroupTextFieldFrame(props: {
  readonly control: HubTextFieldControl;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const autosave = props.control.autosave;
  if (!autosave) return <div className={props.className}>{props.children}</div>;
  const { edited, saving, conflict, error } = autosave;
  return (
    <div
      className={props.className}
      onBlur={(event) => {
        if (edited && !saving && focusLeft(event)) autosave.saveOnLeave();
      }}
      onKeyDown={(event) => {
        if (!edited || !submitsSingleLineField(event)) return;
        event.preventDefault();
        autosave.save();
      }}
    >
      {props.children}
      <DisclosureRegion open={edited}>
        <div className="space-y-1.5 pt-2">
          {conflict ? (
            <p className="text-ui-sm text-destructive" role="alert">
              {t("workspace:hubTextChangedElsewhere")}
            </p>
          ) : error ? (
            <p className="text-ui-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div
            className="flex flex-wrap items-center gap-2"
            onPointerDown={(event) => event.preventDefault()}
          >
            <Button type="button" size="xs" disabled={saving} onClick={autosave.save}>
              {saving ? t("common:saving") : t("workspace:scripts_saveChanges")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={saving}
              onClick={autosave.discard}
            >
              {t("workspace:hubTextDiscard")}
            </Button>
          </div>
        </div>
      </DisclosureRegion>
    </div>
  );
}
