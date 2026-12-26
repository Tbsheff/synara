import type { ProjectId } from "@synara/contracts";
import { formatCompact } from "@synara/profile-ui/formatting";
import { useQuery } from "@tanstack/react-query";

import {
  SettingsEmptyState,
  SettingsListRow,
  SettingsSectionShell,
} from "~/components/settings/SettingsPanelPrimitives";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useTranslation } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";

import { summarizeHubUsage } from "./groupSettingsDialog.logic";

export function GroupUsageSection(props: { readonly projectId: ProjectId }) {
  const { t, formatLocale } = useTranslation();
  const usage = useQuery({
    queryKey: ["hub-usage", props.projectId],
    queryFn: () => ensureNativeApi().projectAgent.getUsage({ projectId: props.projectId }),
    staleTime: 0,
  });

  if (usage.isPending) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Spinner aria-label={t("workspace:hubUsageLoading")} className="size-4" />
      </div>
    );
  }
  if (usage.isError) {
    return (
      <SettingsEmptyState layout="status" tone="destructive">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
          <span>{usage.error.message}</span>
          <Button size="xs" variant="outline" onClick={() => void usage.refetch()}>
            {t("workspace:hubRetry")}
          </Button>
        </div>
      </SettingsEmptyState>
    );
  }

  const summary = summarizeHubUsage(usage.data.threads);
  const threads = usage.data.threads.filter((thread) => thread.role === "thread");
  const tokens = (value: number | null, emphasized = false) => (
    <span
      className={
        value === null
          ? "text-ui-sm text-muted-foreground"
          : emphasized
            ? "text-ui font-medium text-foreground tabular-nums"
            : "text-ui tabular-nums"
      }
    >
      {value === null
        ? t("workspace:hubUsageNotReported")
        : t("workspace:hubUsageTokens", { tokens: formatCompact(value, formatLocale) })}
    </span>
  );
  const share =
    summary.coordinatorShare === null
      ? null
      : new Intl.NumberFormat(formatLocale, {
          style: "percent",
          maximumFractionDigits: 1,
        }).format(summary.coordinatorShare);

  return (
    <div className="space-y-8">
      <SettingsSectionShell title="workspace:hubUsageTitle">
        <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
          <SettingsListRow
            inlineActions
            title={t("workspace:hubUsageTotal")}
            actions={tokens(summary.totalTokens, true)}
          />
          <SettingsListRow
            inlineActions
            title={t("workspace:coordinator")}
            description={
              share === null ? undefined : t("workspace:hubUsageCoordinatorShare", { share })
            }
            actions={tokens(summary.coordinatorTokens)}
          />
        </div>
        <div className="mt-2 space-y-1 text-ui-sm text-muted-foreground text-pretty">
          {summary.unreportedThreads > 0 ? (
            <p>{t("workspace:hubUsageUnreported", { count: summary.unreportedThreads })}</p>
          ) : null}
          <p>{t("workspace:hubUsageSource")}</p>
        </div>
      </SettingsSectionShell>

      <SettingsSectionShell title="workspace:hubUsageByThread">
        {threads.length === 0 ? (
          <SettingsEmptyState layout="status">
            {t("workspace:hubUsageNoThreads")}
          </SettingsEmptyState>
        ) : (
          <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
            {threads.map((thread) => (
              <SettingsListRow
                key={thread.threadId}
                inlineActions
                title={thread.title ?? t("workspace:hubUsageUntitledThread")}
                description={thread.deleted ? t("workspace:hubUsageDeletedThread") : undefined}
                actions={tokens(thread.tokens)}
              />
            ))}
          </div>
        )}
      </SettingsSectionShell>
    </div>
  );
}
