import type { ProviderInstanceId, ProviderKind, ThreadId } from "@synara/contracts";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useMemo, useState, type ComponentProps } from "react";
import { useShallow } from "zustand/react/shallow";

import { appHistory } from "~/appNavigation";
import { useAppSettings } from "~/appSettings";
import { useTranslation } from "~/i18n";
import { ArrowRightIcon } from "~/lib/icons";
import type { ProviderUsageDisplayRow } from "~/lib/providerUsageDisplay";
import { rateLimitWindowDisplayLabel } from "~/lib/rateLimits";
import { serverAllProviderUsageQueryOptions } from "~/lib/serverReactQuery";
import { cn } from "~/lib/utils";
import { ensureNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { createProjectSelector } from "~/storeSelectors";
import { selectRailUsageRows } from "../AppRailUsage.logic";
import { formatResetTime } from "../chat/ComposerUsageLimitCapsules";
import { ContextWindowDetails, type ContextWindowMeter } from "../chat/ContextWindowMeter";
import { useProjectAgentSummariesStore } from "../chat/project/useProjectAgentSummaries";
import { useProviderUsageMenuModel } from "../ProviderUsageMenuControl";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import "./hubComposer.css";

const GroupSettingsDialog = lazy(() =>
  import("../chat/group/GroupSettingsDialog").then((module) => ({
    default: module.GroupSettingsDialog,
  })),
);

const TOP_THREAD_LIMIT = 4;
const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const usedPercent = (row: ProviderUsageDisplayRow) => 100 - row.remainingPercent;

function UsageRing({ percent }: { readonly percent: number }) {
  return (
    <svg viewBox="0 0 14 14" className="hub-composer-ring" aria-hidden="true">
      <circle cx="7" cy="7" r={RING_RADIUS} data-track="" />
      {percent > 0 ? (
        <circle
          cx="7"
          cy="7"
          r={RING_RADIUS}
          data-arc=""
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - Math.min(100, percent) / 100)}
        />
      ) : null}
    </svg>
  );
}

function UsageMeter({
  label,
  resetText,
  percent,
}: {
  readonly label: string;
  readonly resetText: string | null;
  readonly percent: number;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 truncate">{label}</span>
        <span className="ml-auto flex shrink-0 gap-3 text-hub-ink-2">
          {resetText ? <span>{resetText}</span> : null}
          <span className="text-hub-ink tabular-nums">{`${percent}%`}</span>
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="hub-composer-meter"
        data-empty={percent === 0 ? "" : undefined}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function HubThreadUsage({
  usage,
  onOpenThread,
}: {
  readonly usage: {
    readonly threadId: ThreadId;
    readonly title: string | null;
    readonly tokens: number;
    readonly share: number;
  };
  readonly onOpenThread: ((threadId: ThreadId) => void) | null;
}) {
  const { t, formatLocale } = useTranslation();
  const running = useStore(
    (store) => store.sidebarThreadSummaryById[usage.threadId]?.session?.status === "running",
  );
  const compact = new Intl.NumberFormat(formatLocale, {
    notation: "compact",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(usage.tokens);
  const share = new Intl.NumberFormat(formatLocale, {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(usage.share);
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        <span className="hub-composer-thread-dot" data-running={running ? "" : undefined} />
        <span className="sr-only">
          {running ? t("workspace:hubComposerThreadRunning") : t("workspace:hubComposerThreadIdle")}
        </span>
        <span className="truncate">{usage.title ?? t("workspace:hubUsageUntitledThread")}</span>
      </span>
      <span className="ml-auto shrink-0 text-hub-ink-2 tabular-nums">{`${compact} · ${share}`}</span>
    </>
  );
  if (onOpenThread === null) return <div className="flex items-center gap-2">{content}</div>;
  return (
    <button
      type="button"
      className="hub-focus flex w-full cursor-pointer items-center gap-2 rounded-[8px] text-left"
      onClick={() => onOpenThread(usage.threadId)}
    >
      {content}
    </button>
  );
}

export function HubComposerUsage({
  threadId,
  provider,
  instanceId,
  contextMeter,
  onOpenThread,
}: {
  readonly threadId: ThreadId;
  readonly provider: ProviderKind;
  readonly instanceId: ProviderInstanceId | undefined;
  readonly contextMeter: ComponentProps<typeof ContextWindowMeter> | null;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const { t, formatLocale } = useTranslation();
  const { settings } = useAppSettings();
  const [open, setOpen] = useState(false);
  const [usageDialogOpen, setUsageDialogOpen] = useState(false);
  const model = useProviderUsageMenuModel(provider, { instanceId });
  const planName =
    useQuery(
      serverAllProviderUsageQueryOptions({
        scope: provider === "antigravity" ? "antigravity" : "other",
      }),
    ).data?.find(
      (snapshot) =>
        snapshot.provider === provider &&
        (snapshot.instanceId ?? snapshot.provider) === (instanceId ?? provider),
    )?.planName ?? null;
  const hub = useProjectAgentSummariesStore(
    useShallow((state) => {
      for (const summary of state.summariesByProjectId.values()) {
        if (summary.coordinatorThreadId === threadId) {
          return { projectId: summary.projectId, isCoordinator: true };
        }
        if (summary.memberThreadIds?.includes(threadId)) {
          return { projectId: summary.projectId, isCoordinator: false };
        }
      }
      return { projectId: null, isCoordinator: false };
    }),
  );
  const hubProject = useStore(useMemo(() => createProjectSelector(hub.projectId), [hub.projectId]));
  const hubUsage = useQuery({
    queryKey: ["hub-usage", hub.projectId],
    queryFn: () => ensureNativeApi().projectAgent.getUsage({ projectId: hub.projectId! }),
    enabled: open && hub.projectId !== null,
    staleTime: 0,
  });

  const primaryRow = selectRailUsageRows(model.rows, model.primaryRow, "weekly")[0] ?? null;
  const contextPercent = contextMeter?.usage.usedPercentage ?? null;
  if (primaryRow === null && contextMeter === null) return null;

  const resetText = (row: ProviderUsageDisplayRow) =>
    row.resetsAt
      ? t("workspace:hubComposerUsageResets", {
          time: formatResetTime(
            Date.parse(row.resetsAt),
            Date.now(),
            formatLocale,
            settings.timestampFormat,
          ),
        })
      : null;
  const ringPercent = primaryRow ? usedPercent(primaryRow) : Math.round(contextPercent ?? 0);
  const summary = `${
    primaryRow
      ? rateLimitWindowDisplayLabel(primaryRow.label, t)
      : t("chat:sessionStatus_contextWindow")
  }: ${ringPercent}%`;
  const detail = [
    primaryRow ? resetText(primaryRow) : null,
    contextMeter?.usage.compactsAutomatically ? t("workspace:hubComposerCompacts") : null,
  ].filter((part): part is string => part !== null);

  const reported = (hubUsage.data?.threads ?? []).flatMap((thread) =>
    thread.tokens === null ? [] : [{ ...thread, tokens: thread.tokens }],
  );
  const totalTokens = reported.reduce((total, thread) => total + thread.tokens, 0);
  const shares = reported.map((thread) => ({
    ...thread,
    share: totalTokens === 0 ? 0 : thread.tokens / totalTokens,
  }));
  const threadUsage = hub.isCoordinator
    ? shares
        .filter((thread) => thread.role === "thread")
        .toSorted((left, right) => right.tokens - left.tokens)
        .slice(0, TOP_THREAD_LIMIT)
    : shares.filter((thread) => thread.threadId === threadId);

  const threadSection =
    threadUsage.length > 0 ? (
      <section className="hub-composer-usage-section">
        <header>
          <span>
            {hub.isCoordinator
              ? t("workspace:hubComposerTopThreads")
              : t("workspace:hubComposerThisThread")}
          </span>
          <span>
            {hub.isCoordinator
              ? t("workspace:hubComposerShareOfTokens", {
                  tokens: new Intl.NumberFormat(formatLocale, {
                    notation: "compact",
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  }).format(totalTokens),
                })
              : t("workspace:hubComposerShareOfHub")}
          </span>
        </header>
        <div className="flex flex-col gap-3">
          {threadUsage.map((thread) => (
            <HubThreadUsage
              key={thread.threadId}
              usage={thread}
              onOpenThread={
                hub.isCoordinator && !thread.deleted
                  ? (targetId) => {
                      setOpen(false);
                      onOpenThread(targetId);
                    }
                  : null
              }
            />
          ))}
        </div>
      </section>
    ) : null;
  const contextSection = contextMeter ? (
    <section className="hub-composer-usage-section">
      <div data-hub-context="" className="pt-1.5">
        <ContextWindowDetails {...contextMeter} open={open} />
      </div>
    </section>
  ) : null;
  const limitsSection =
    model.rows.length > 0 ? (
      <section className="hub-composer-usage-section">
        <header>
          <span>
            {[t("workspace:hubComposerPlanLimits"), planName].filter(Boolean).join(" · ")}
          </span>
          <button
            type="button"
            className="hub-focus hub-composer-usage-link"
            aria-label={t("workspace:hubComposerSeeAllLabel")}
            onClick={() => {
              setOpen(false);
              appHistory.push("/settings?section=usage");
            }}
          >
            {t("workspace:hubComposerSeeAll")}
            <ArrowRightIcon aria-hidden="true" className="size-3" />
          </button>
        </header>
        <div className="flex flex-col gap-3">
          {model.rows.map((row) => (
            <UsageMeter
              key={row.id}
              label={rateLimitWindowDisplayLabel(row.label, t)}
              resetText={resetText(row)}
              percent={usedPercent(row)}
            />
          ))}
        </div>
      </section>
    ) : null;

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          contextMeter?.onOpenChange?.(nextOpen);
        }}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                aria-label={t("workspace:hubComposerUsageLabel", {
                  detail: [summary, ...detail].join(", "),
                })}
                className="hub-composer-usage-trigger"
              />
            }
          >
            <UsageRing percent={ringPercent} />
          </TooltipTrigger>
          {open ? null : (
            <TooltipPopup
              side="top"
              className="hub-tooltip hub-composer-usage-tooltip"
              viewportClassName="p-0"
            >
              <span className="block">{summary}</span>
              {detail.length > 0 ? <span data-detail="">{detail.join(" · ")}</span> : null}
            </TooltipPopup>
          )}
        </Tooltip>
        <PopoverPopup
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="hub-composer-usage"
          aria-label={t("workspace:hubComposerUsage")}
        >
          {hub.isCoordinator ? (
            <>
              {limitsSection}
              {threadSection}
              {contextSection}
            </>
          ) : (
            <>
              {threadSection}
              {contextSection}
              {limitsSection}
            </>
          )}
          {hubProject ? (
            <section className="hub-composer-usage-section">
              <button
                type="button"
                className={cn("hub-focus", "hub-composer-usage-all")}
                onClick={() => {
                  setOpen(false);
                  setUsageDialogOpen(true);
                }}
              >
                {t("workspace:hubComposerSeeFullUsage")}
                <ArrowRightIcon aria-hidden="true" className="size-4" />
              </button>
            </section>
          ) : null}
        </PopoverPopup>
      </Popover>
      {usageDialogOpen && hubProject ? (
        <Suspense fallback={null}>
          <GroupSettingsDialog
            open
            mode="edit"
            projectId={hubProject.id}
            projectName={hubProject.name}
            workspacePath={hubProject.cwd}
            defaultModelSelection={hubProject.defaultModelSelection}
            initialSection="usage"
            onOpenChange={setUsageDialogOpen}
          />
        </Suspense>
      ) : null}
    </>
  );
}
