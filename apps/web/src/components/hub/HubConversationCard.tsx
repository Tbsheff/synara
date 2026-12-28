import type { ComponentProps, ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { cn } from "~/lib/utils";

import "./hubConversation.css";

export function HubCard({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("hub-question-card", className)} {...props} />;
}

export function HubCardHeader({
  sourceTitle,
  onOpenSource,
  title,
  aside,
}: {
  readonly sourceTitle?: string | undefined;
  readonly onOpenSource?: (() => void) | undefined;
  readonly title: ReactNode;
  readonly aside?: ReactNode;
}) {
  return (
    <>
      {sourceTitle !== undefined ? (
        <div className="hub-question-card__source">
          <button type="button" title={sourceTitle} onClick={onOpenSource} className="hub-focus">
            <CentralIcon name="bubble-5" className="size-3.5 shrink-0" />
            <span className="truncate">{sourceTitle}</span>
          </button>
        </div>
      ) : null}
      <div className="hub-question-card__title" dir="auto">
        <p>{title}</p>
        {aside}
      </div>
    </>
  );
}

export function HubCardOption({
  tile,
  title,
  badge,
  description,
  trailing,
  tone,
  className,
  ...props
}: Omit<ComponentProps<"button">, "title"> & {
  readonly tile: string;
  readonly title: ReactNode;
  readonly badge?: ReactNode;
  readonly description?: ReactNode;
  readonly trailing?: ReactNode;
  readonly tone?: "neutral" | "destructive" | undefined;
}) {
  return (
    <button
      type="button"
      dir="auto"
      data-tone={tone}
      className={cn("hub-question-option", className)}
      {...props}
    >
      <span aria-hidden className="hub-question-option__tile">
        {tile}
      </span>
      <span className="hub-question-option__text">
        <span className="hub-question-option__title">
          {title}
          {badge ? <span className="hub-question-option__badge">{badge}</span> : null}
        </span>
        {description ? (
          <span className="hub-question-option__description">{description}</span>
        ) : null}
      </span>
      <span aria-hidden className="hub-question-option__mark">
        {trailing}
        <CentralIcon name="arrow-corner-down-left" className="hub-question-option__return" />
      </span>
    </button>
  );
}

export function HubCardButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button type="button" className={cn("hub-question-button hub-focus", className)} {...props} />
  );
}

export function HubCardFooter({
  onOpenSource,
  children,
}: {
  readonly onOpenSource?: (() => void) | undefined;
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="hub-question-card__footer">
      {onOpenSource ? (
        <HubCardButton onClick={onOpenSource}>{t("workspace:hubViewThread")}</HubCardButton>
      ) : null}
      {children}
    </div>
  );
}
