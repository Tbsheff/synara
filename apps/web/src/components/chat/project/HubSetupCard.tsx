import type { HubSetupRecommendations, MessageId, ProjectId } from "@synara/contracts";
import { type ReactNode, useContext, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { settleAfter } from "~/lib/settle";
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
      className="hub-card my-2 min-w-0 max-w-[36rem] space-y-3 rounded-xl px-3.5 py-3"
      data-scroll-anchor-ignore
    >
      <header>
        <h3 className="text-ui font-medium text-foreground">
          {requested ? t("workspace:hubSetupUpdated") : t("workspace:hubSetupRecommendations")}
        </h3>
        {requested ? null : (
          <p className="text-ui-sm text-pretty text-muted-foreground">
            {t("workspace:hubSetupRecommendationsDetail")}
          </p>
        )}
      </header>
      {repositories.length > 0 ? (
        <SetupGroup title={t("workspace:hubSetupRepositories")}>
          {repositories.map(({ projectId, project, linked, reason }) => (
            <SetupRow
              key={projectId}
              title={project?.name ?? projectId}
              detail={project ? reason : t("workspace:hubSetupUnavailable")}
              checked={project !== undefined && !off.has(projectId)}
              disabled={locked || !project}
              status={
                linked
                  ? t("workspace:hubSetupLinked")
                  : requested
                    ? t("workspace:hubSetupSkipped")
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
                    ? t("workspace:hubSetupRequested")
                    : t("workspace:hubSetupSkipped")
                  : null
              }
              onCheckedChange={(on) => toggle(`schedule:${index}`, on)}
            />
          ))}
        </SetupGroup>
      ) : null}
      {requested ? null : (
        <Button size="sm" disabled={locked || nothingChosen} onClick={() => void update()}>
          {updating ? t("workspace:hubUpdatingSetup") : t("workspace:hubUpdateSetup")}
        </Button>
      )}
    </section>
  );
}

function SetupGroup({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="pb-1 text-ui-xs text-muted-foreground">{title}</h4>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function SetupRow({
  title,
  meta,
  detail,
  checked,
  disabled,
  status,
  onCheckedChange,
}: {
  readonly title: string;
  readonly meta?: string;
  readonly detail: string | undefined;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly status: string | null;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const titleId = useId();
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span id={titleId} className="min-w-0 text-ui wrap-anywhere text-foreground">
            {title}
          </span>
          {meta ? (
            <span className="min-w-0 text-ui-xs wrap-anywhere text-muted-foreground">{meta}</span>
          ) : null}
        </div>
        {detail ? (
          <p className="text-ui-sm leading-5 text-pretty wrap-anywhere text-muted-foreground">
            {detail}
          </p>
        ) : null}
      </div>
      {status ? (
        <span className="shrink-0 text-ui-xs text-muted-foreground">{status}</span>
      ) : (
        <Switch
          aria-labelledby={titleId}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      )}
    </div>
  );
}
