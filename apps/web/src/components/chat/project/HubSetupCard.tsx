import type { HubSetupRecommendations, MessageId, ProjectId } from "@synara/contracts";
import { type ReactNode, useContext, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { LiveStatusSpinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { CheckIcon } from "~/lib/icons";
import { settleAfter } from "~/lib/settle";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { HubConversationContext } from "./hubConversationContext";
import {
  hubSetupMessageId,
  hubSetupMessagePrefix,
  requestedScheduleIndexes,
} from "./hubCards.logic";
import { sendHubUserMessage } from "./sendHubUserMessage";
import { useProjectAgentSummariesStore } from "./useProjectAgentSummaries";
import { useThreadMessageIds } from "./useThreadMessageIds";

const NONE: ReadonlySet<string> = new Set();
const NO_PROJECTS: readonly ProjectId[] = [];

export function HubSetupCard({
  sourceMessageId,
  cardKey,
  card,
  settled,
}: {
  readonly sourceMessageId: MessageId;
  readonly cardKey: string;
  readonly card: HubSetupRecommendations;
  readonly settled: boolean;
}) {
  const { t } = useTranslation();
  const hub = useContext(HubConversationContext);
  const projects = useStore((state) => state.projects);
  const linkedIds = useProjectAgentSummariesStore((state) =>
    hub
      ? (state.summariesByProjectId.get(hub.projectId)?.linkedProjectIds ?? NO_PROJECTS)
      : NO_PROJECTS,
  );
  const prefix = hubSetupMessagePrefix(sourceMessageId, cardKey);
  const requested = requestedScheduleIndexes(
    prefix,
    useThreadMessageIds(hub?.threadId ?? null, prefix),
  );
  const [off, setOff] = useState(NONE);
  const [updating, setUpdating] = useState(false);
  const inFlight = useRef(false);

  const repositories = [
    ...new Map(card.repositories.map((entry) => [entry.projectId, entry])).values(),
  ].map((entry) => ({
    ...entry,
    project: projects.find(
      (project) => project.id === entry.projectId && project.kind === "project",
    ),
    linked: linkedIds.includes(entry.projectId),
  }));
  const chosenRepositories = repositories.filter(
    (entry) => entry.project && !entry.linked && !off.has(entry.projectId),
  );
  const chosenSchedules = card.schedules.flatMap((_, index) =>
    off.has(`schedule:${index}`) ? [] : [index],
  );
  const locked = !hub || !settled || updating;
  const nothingChosen = chosenRepositories.length + chosenSchedules.length === 0;

  const toggle = (key: string, on: boolean) =>
    setOff((current) => {
      const next = new Set(current);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });

  const update = async () => {
    const api = readNativeApi();
    if (!hub || !api || locked || nothingChosen || inFlight.current) return;
    inFlight.current = true;
    setUpdating(true);
    let sent = false;
    await settleAfter(
      async () => {
        try {
          for (const entry of chosenRepositories) {
            const overview = await api.projectAgent.linkProject({
              requestId: crypto.randomUUID(),
              projectId: hub.projectId,
              linkedProjectId: entry.projectId,
            });
            useProjectAgentSummariesStore.getState().applyOverview(overview);
          }
          await sendHubUserMessage({
            threadId: hub.threadId,
            messageId: hubSetupMessageId(prefix, chosenSchedules),
            text: [
              t("workspace:hubSetupMessage"),
              ...(chosenRepositories.length > 0
                ? [
                    "",
                    t("workspace:hubSetupMessageLinked", {
                      names: chosenRepositories.map((entry) => entry.project!.name).join(", "),
                    }),
                  ]
                : []),
              ...(chosenSchedules.length > 0
                ? [
                    "",
                    t("workspace:hubSetupMessageSchedules"),
                    ...chosenSchedules.map((index) => {
                      const schedule = card.schedules[index]!;
                      return `- ${schedule.title} (${schedule.cadence}): ${schedule.task}`;
                    }),
                  ]
                : []),
            ].join("\n"),
          });
          sent = true;
        } catch (error) {
          toastManager.add({
            type: "error",
            title: t("workspace:hubCouldNotUpdateSetup"),
            description: error instanceof Error ? error.message : undefined,
          });
        }
      },
      () => {
        if (sent) return;
        inFlight.current = false;
        setUpdating(false);
      },
    );
  };

  return (
    <section
      aria-label={t("workspace:hubSetupRecommendations")}
      className="hub-card my-2 min-w-0 max-w-[36rem] overflow-hidden rounded-xl"
      data-scroll-anchor-ignore
    >
      <header className="border-b border-[var(--app-surface-divider)] px-3.5 py-3">
        <h3 className="text-ui font-medium leading-snug text-foreground">
          {requested ? t("workspace:hubSetupUpdated") : t("workspace:hubSetupRecommendations")}
        </h3>
        {requested ? null : (
          <p className="mt-0.5 text-ui-sm leading-5 text-pretty text-muted-foreground">
            {t("workspace:hubSetupRecommendationsDetail")}
          </p>
        )}
      </header>
      <div className="space-y-5 px-3.5 py-3">
        {repositories.length > 0 ? (
          <SetupGroup title={t("workspace:hubSetupRepositories")}>
            {repositories.map(({ projectId, project, linked, reason }) => (
              <SetupRow
                key={projectId}
                title={project?.name ?? projectId}
                detail={project ? reason : t("workspace:hubSetupUnavailable")}
                checked={project !== undefined && !off.has(projectId)}
                disabled={locked || !project}
                muted={!project}
                status={
                  linked
                    ? { label: t("workspace:hubSetupLinked"), applied: true }
                    : requested
                      ? { label: t("workspace:hubSetupSkipped"), applied: false }
                      : null
                }
                onCheckedChange={(on) => toggle(projectId, on)}
              />
            ))}
          </SetupGroup>
        ) : null}
        {card.schedules.length > 0 ? (
          <SetupGroup title={t("workspace:hubSetupSchedules")}>
            {card.schedules.map((schedule, index) => (
              <SetupRow
                key={`${index}:${schedule.title}`}
                title={schedule.title}
                meta={schedule.cadence}
                detail={schedule.task}
                checked={!off.has(`schedule:${index}`)}
                disabled={locked}
                status={
                  requested
                    ? requested.has(index)
                      ? { label: t("workspace:hubSetupRequested"), applied: true }
                      : { label: t("workspace:hubSetupSkipped"), applied: false }
                    : null
                }
                onCheckedChange={(on) => toggle(`schedule:${index}`, on)}
              />
            ))}
          </SetupGroup>
        ) : null}
      </div>
      {requested ? null : (
        <footer className="flex items-center justify-between gap-2 border-t border-[var(--app-surface-divider)] px-3.5 py-2.5">
          <Button
            size="sm"
            className="transition-[background-color,opacity,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.96] disabled:opacity-40"
            disabled={locked || nothingChosen}
            onClick={() => void update()}
          >
            {updating ? <LiveStatusSpinner className="size-3.5 shrink-0" /> : null}
            {updating ? t("workspace:hubUpdatingSetup") : t("workspace:hubUpdateSetup")}
          </Button>
        </footer>
      )}
    </section>
  );
}

function SetupGroup({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="pb-2 text-ui-xs font-medium text-muted-foreground">{title}</h4>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function SetupRow({
  title,
  meta,
  detail,
  checked,
  disabled,
  muted,
  status,
  onCheckedChange,
}: {
  readonly title: string;
  readonly meta?: string;
  readonly detail: string | undefined;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly muted?: boolean;
  readonly status: { readonly label: string; readonly applied: boolean } | null;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const titleId = useId();
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            id={titleId}
            className={cn(
              "min-w-0 text-ui leading-5 wrap-anywhere",
              muted ? "font-normal text-muted-foreground" : "font-medium text-foreground",
            )}
          >
            {title}
          </span>
          {meta ? (
            <span className="inline-flex min-w-0 items-center rounded bg-foreground/[0.06] px-1.5 py-px text-ui-xs leading-4 wrap-anywhere text-muted-foreground">
              {meta}
            </span>
          ) : null}
        </div>
        {detail ? (
          <p className="mt-0.5 text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
            {detail}
          </p>
        ) : null}
      </div>
      {status ? (
        <span className="inline-flex min-h-5 shrink-0 items-center gap-1 whitespace-nowrap text-ui-xs font-medium text-muted-foreground">
          {status.applied ? (
            <CheckIcon aria-hidden className="size-3 shrink-0 text-status-success" />
          ) : null}
          <span>{status.label}</span>
        </span>
      ) : (
        <Switch
          className="mt-0.5"
          aria-labelledby={titleId}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      )}
    </div>
  );
}
