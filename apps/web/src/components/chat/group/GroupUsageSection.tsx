import type { ProjectId, ThreadId } from "@synara/contracts";
import { findPullRequestLink, pullRequestLinkKey } from "@synara/shared/threadPullRequestLinks";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { collectGroupThreadPullRequests } from "~/components/chat/project/groupOverview.logic";
import { HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

import { summarizeHubUsage } from "./groupSettingsDialog.logic";

import "~/components/hub/settingsrest.css";

const HEAD_CELL = "pb-2 text-left text-hub-sm font-normal leading-5 text-hub-ink-2";
const BODY_CELL = "h-11 py-1.5 pr-3 align-middle";

function Stat(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <span className="hub-usage-stat font-hub-label tabular-nums text-hub-ink">
        {props.children}
      </span>
      <span className="text-hub text-hub-ink-2">{props.label}</span>
    </div>
  );
}

export function GroupUsageSection(props: {
  readonly projectId: ProjectId;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { t, formatLocale } = useTranslation();
  const summaries = useStore((state) => state.sidebarThreadSummaryById);
  const usage = useQuery({
    queryKey: ["hub-usage", props.projectId],
    queryFn: () => ensureNativeApi().projectAgent.getUsage({ projectId: props.projectId }),
    staleTime: 0,
  });

  if (usage.isPending) {
    return (
      <div className="flex justify-center py-6 text-hub-ink-2">
        <Spinner aria-label={t("workspace:hubUsageLoading")} className="size-4" />
      </div>
    );
  }
  if (usage.isError) {
    return (
      <div role="alert" className="flex items-center justify-between gap-7 py-3">
        <span className="text-hub text-hub-danger">{usage.error.message}</span>
        <button
          type="button"
          className={HUB_SECONDARY_BUTTON_CLASS}
          onClick={() => void usage.refetch()}
        >
          {t("workspace:hubRetry")}
        </button>
      </div>
    );
  }

  const summary = summarizeHubUsage(usage.data.threads);
  const threads = usage.data.threads
    .filter((thread) => thread.role === "thread")
    .toSorted((left, right) => (right.tokens ?? -1) - (left.tokens ?? -1));

  const madeBy = (threadId: ThreadId) => {
    const thread = summaries[threadId];
    if (!thread) return [];
    const current = thread.lastKnownPr;
    const lacksRicherLinkedEntry =
      current && !findPullRequestLink(thread.pullRequests, current.url);
    return collectGroupThreadPullRequests(thread, lacksRicherLinkedEntry ? current : null);
  };
  const madeLabel = (count: number) =>
    count > 0 ? t("workspace:hubUsageMadePullRequests", { count }) : null;
  const coordinatorMade = usage.data.threads
    .filter((thread) => thread.role === "coordinator")
    .reduce((sum, thread) => sum + madeBy(thread.threadId).length, 0);
  const pullRequests = [
    ...new Map(
      usage.data.threads
        .flatMap((thread) => madeBy(thread.threadId))
        .map((pullRequest) => [pullRequestLinkKey(pullRequest.url), pullRequest] as const),
    ).values(),
  ];
  const reportsChanges =
    pullRequests.length > 0 &&
    pullRequests.every(
      (pullRequest) => pullRequest.additions != null && pullRequest.deletions != null,
    );

  const compactFormat = new Intl.NumberFormat(formatLocale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const compact = (value: number) => compactFormat.format(value);
  const percent = new Intl.NumberFormat(formatLocale, {
    style: "percent",
    maximumFractionDigits: 0,
  });
  const total = summary.totalTokens;
  const unreported = (
    <>
      <span aria-hidden className="text-hub-ink-2">
        —
      </span>
      <span className="sr-only">{t("workspace:hubUsageNotReported")}</span>
    </>
  );
  const tokenCells = (value: number | null) => (
    <>
      <td className={`${BODY_CELL} text-right tabular-nums`}>
        {value === null ? unreported : compact(value)}
      </td>
      <td className={`${BODY_CELL} pl-1 text-right tabular-nums`}>
        {value === null || !total ? (
          <span aria-hidden className="text-hub-ink-2">
            —
          </span>
        ) : (
          percent.format(value / total)
        )}
      </td>
      <td />
    </>
  );
  const segments = [
    {
      kind: "coordinator",
      label: t("workspace:coordinator"),
      value: summary.coordinatorTokens,
    },
    {
      kind: "threads",
      label: t("workspace:hubNotifyThreads"),
      value: total === null ? null : Math.max(0, total - (summary.coordinatorTokens ?? 0)) || null,
    },
  ].filter((segment): segment is typeof segment & { value: number } => Boolean(segment.value));

  return (
    <div className="flex flex-col gap-9">
      <section className="flex flex-col gap-4">
        <h3 className="flex h-7 items-center text-hub text-hub-ink">
          {t("workspace:hubUsageActivity")}
        </h3>
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <Stat label={t("workspace:hubUsagePullRequests")}>{pullRequests.length}</Stat>
          {reportsChanges ? (
            <Stat label={t("workspace:hubUsageCodeChanges")}>
              <span className="text-[rgb(0_108_16)] dark:text-[rgb(50_215_75)]">
                +{compact(pullRequests.reduce((sum, pr) => sum + (pr.additions ?? 0), 0))}
              </span>{" "}
              <span className="text-hub-danger">
                −{compact(pullRequests.reduce((sum, pr) => sum + (pr.deletions ?? 0), 0))}
              </span>
            </Stat>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex h-6 items-center justify-between gap-4 text-hub text-hub-ink">
          <h3>{t("workspace:hubUsageTokensHeading")}</h3>
          <span className="tabular-nums">
            {total === null ? t("workspace:hubUsageNotReported") : compact(total)}
          </span>
        </div>
        {segments.length > 0 ? (
          <div className="flex flex-col gap-4">
            <div aria-hidden className="flex h-2 gap-px overflow-hidden rounded-[4px]">
              {segments.map((segment) => (
                <div
                  key={segment.kind}
                  data-hub-usage-kind={segment.kind}
                  className="min-w-[3px] basis-0 rounded-[2px] bg-(--hub-usage-color)"
                  style={{ flexGrow: segment.value }}
                />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-7 gap-y-2 text-hub-sm leading-[17px]">
              {segments.map((segment) => (
                <li key={segment.kind} className="flex items-center gap-2">
                  <span
                    aria-hidden
                    data-hub-usage-kind={segment.kind}
                    className="size-2.5 rounded-[2px] bg-(--hub-usage-color)"
                  />
                  <span className="text-hub-ink-2">{segment.label}</span>
                  <span className="tabular-nums text-hub-ink">{compact(segment.value)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[540px] table-fixed border-separate border-spacing-0 text-hub text-hub-ink [&_td]:border-b [&_td]:border-[rgb(0_0_0/8%)] [&_th]:border-b [&_th]:border-[rgb(0_0_0/8%)] dark:[&_td]:border-[rgb(255_255_255/8%)] dark:[&_th]:border-[rgb(255_255_255/8%)]">
            <colgroup>
              <col />
              <col className="w-48" />
              <col className="w-[72px]" />
              <col className="w-14" />
              <col className="w-[60px]" />
            </colgroup>
            <thead>
              <tr>
                <th className="pb-2 text-left text-hub font-normal text-hub-ink">
                  {t("workspace:hubNotifyThreads")}
                </th>
                <th className={HEAD_CELL}>{t("workspace:hubUsageMade")}</th>
                <th className={`${HEAD_CELL} pr-3 text-right`}>
                  {t("workspace:hubUsageTokensHeading")}
                </th>
                <th className={`${HEAD_CELL} pr-3 pl-1 text-right`}>
                  {t("workspace:hubUsageShare")}
                </th>
                <th aria-hidden />
              </tr>
            </thead>
            <tbody>
              {threads.map((thread) => {
                const title = thread.title ?? t("workspace:hubUsageUntitledThread");
                return (
                  <tr key={thread.threadId}>
                    <th scope="row" className={`${BODY_CELL} text-left font-normal`}>
                      <span className="flex min-w-0 items-center gap-3">
                        {props.onOpenThread && !thread.deleted ? (
                          <button
                            type="button"
                            className="hub-focus min-w-0 cursor-pointer truncate rounded-[2px] text-left underline decoration-hub-ink-3 underline-offset-[3px] outline-none hover:decoration-hub-ink"
                            onClick={() => props.onOpenThread?.(thread.threadId)}
                          >
                            {title}
                          </button>
                        ) : (
                          <span className="min-w-0 truncate">{title}</span>
                        )}
                        {thread.deleted ? (
                          <span className="shrink-0 text-hub-ink-2">
                            {t("workspace:hubUsageDeletedThread")}
                          </span>
                        ) : null}
                      </span>
                    </th>
                    <td className={`${BODY_CELL} truncate text-hub-ink-2`}>
                      {madeLabel(madeBy(thread.threadId).length)}
                    </td>
                    {tokenCells(thread.tokens)}
                  </tr>
                );
              })}
              {threads.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`${BODY_CELL} text-hub-ink-2`}>
                    {t("workspace:hubUsageNoThreads")}
                  </td>
                </tr>
              ) : null}
              <tr>
                <th scope="row" className={`${BODY_CELL} text-left font-normal`}>
                  {t("workspace:coordinator")}
                </th>
                <td className={`${BODY_CELL} truncate text-hub-ink-2`}>
                  {madeLabel(coordinatorMade)}
                </td>
                {tokenCells(summary.coordinatorTokens)}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-2 text-hub-xs leading-[17px] text-hub-ink-2">
          {summary.unreportedThreads > 0 ? (
            <p>{t("workspace:hubUsageUnreported", { count: summary.unreportedThreads })}</p>
          ) : null}
          <p>{t("workspace:hubUsageSource")}</p>
        </div>
      </section>
    </div>
  );
}
