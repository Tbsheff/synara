// FILE: AppRailUsage.tsx
// Purpose: Provider usage rings at the bottom of the app rail, above Help: the provider glyph inside a
//          remaining-quota ring, a hover card with every limit, click opens Settings → Usage.
// Layer: App shell component
// Depends on: the shared provider-usage menu model and panel content, so the rail reads the
//             same numbers as the chat header chip, the Environment panel, and Settings.

import { DEFAULT_SERVER_SETTINGS_VIEW, type ServerProviderUsageSnapshot } from "@synara/contracts";
import { deriveProviderInstances } from "@synara/shared/providerInstances";
import { useQuery } from "@tanstack/react-query";

import { useAppSettings, type RailUsageWindow } from "~/appSettings";
import {
  serverAllProviderUsageQueryOptions,
  serverSettingsQueryOptions,
} from "~/lib/serverReactQuery";
import { resolveProviderUsageSummary } from "~/hooks/useProviderUsageSummary";
import { rateLimitWindowDisplayLabel } from "~/lib/rateLimits";
import { cn } from "~/lib/utils";

import { appRailButtonClassName } from "./AppRail";
import {
  railUsageRingTone,
  getRailUsageAccounts,
  resolveRailUsageAccounts,
  selectRailUsageRows,
  type RailUsageAccount,
  type RailUsageRingTone,
} from "./AppRailUsage.logic";
import { resolveEnvironmentProviderUsageSummary } from "./chat/environment/EnvironmentUsageSection.logic";
import { ProviderAccountDot } from "./ProviderAccountMark";
import { ProviderIcon } from "./ProviderIcon";
import { buildProviderUsageMenuModel } from "./ProviderUsageMenuControl";
import { ProviderUsagePanelContent } from "./ProviderUsagePanelContent";
import {
  SIDEBAR_HOVER_CARD_POPUP_PROPS,
  SIDEBAR_HOVER_CARD_SURFACE_CLASS_NAME,
  SIDEBAR_HOVER_CARD_TRIGGER_PROPS,
} from "./sidebarHoverCardStyles";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "./ui/preview-card";
import { StatusChip } from "./ui/status-chip";
import { type t as translate, useTranslation } from "~/i18n";

// Every ring uses the same scale, so its colour alone says how much is left.
const RING_TONE_CLASS_NAME: Record<RailUsageRingTone, { stroke: string; dot: string }> = {
  healthy: { stroke: "stroke-emerald-500", dot: "bg-emerald-500" },
  fair: { stroke: "stroke-yellow-500", dot: "bg-yellow-500" },
  low: { stroke: "stroke-orange-500", dot: "bg-orange-500" },
  critical: { stroke: "stroke-red-500", dot: "bg-red-500" },
};

// Geometry in px inside the rail's 36px button. Two tracks take a larger box, thinner
// strokes and a smaller glyph, so the tracks keep a 2.25px gap and the glyph clears the
// inner one.
const SINGLE_RING = { size: 28, stroke: 2.5, svgClassName: "size-7", iconClassName: "size-3.5" };
const DOUBLE_RING = { size: 34, stroke: 2.25, svgClassName: "size-8.5", iconClassName: "size-3" };
const RING_SPACING = 4.5;

function railUsageEntry(
  account: RailUsageAccount,
  snapshot: ServerProviderUsageSnapshot,
  window: RailUsageWindow,
  t: typeof translate,
) {
  const { instance, label } = account;
  const provider = instance.driver;
  const model = buildProviderUsageMenuModel(
    {
      provider,
      providerSnapshot: snapshot,
      usageSummary: {
        ...resolveProviderUsageSummary({
          provider,
          authoritativeLiveSnapshot: snapshot,
          accountRateLimits: [],
        }),
        isLoading: false,
      },
    },
    t,
  );

  // A failed fetch keeps a dimmed, empty ring (its card says why) so a chosen provider does
  // not vanish on a network blip. Otherwise nothing displayable (still loading, signed out,
  // or no usage source) means no ring.
  if (snapshot.status !== "error" && model.rows.length === 0 && model.usageLines.length === 0) {
    return null;
  }

  const summary = resolveEnvironmentProviderUsageSummary(
    {
      providerName: label,
      rows: model.rows,
      snapshot,
      hasUsageLines: model.usageLines.length > 0,
    },
    t,
  );
  const rings = selectRailUsageRows(model.rows, model.primaryRow, window).map((row) => ({
    row,
    tone: RING_TONE_CLASS_NAME[railUsageRingTone(row.remainingPercent)],
  }));
  return { account, snapshot, summary, model, rings };
}

type UsageEntry = NonNullable<ReturnType<typeof railUsageEntry>>;

function AppRailUsageRing({ entry, small = false }: { entry: UsageEntry; small?: boolean }) {
  const { rings, account, snapshot } = entry;
  const { instance } = account;
  const provider = instance.driver;
  const unavailable = snapshot.status === "error";
  const ring = rings.length > 1 ? DOUBLE_RING : SINGLE_RING;
  const outerRadius = (ring.size - ring.stroke) / 2;

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      role="img"
      aria-label={entry.summary.ariaLabel}
    >
      <svg
        viewBox={`0 0 ${ring.size} ${ring.size}`}
        className={cn("-rotate-90", small ? "size-4" : ring.svgClassName)}
        fill="none"
        aria-hidden
      >
        {rings.length === 0 ? (
          <circle
            cx={ring.size / 2}
            cy={ring.size / 2}
            r={outerRadius}
            strokeWidth={ring.stroke}
            className="stroke-current opacity-15"
          />
        ) : null}
        {rings.map(({ row, tone }, index) => (
          <g key={row.id}>
            <circle
              cx={ring.size / 2}
              cy={ring.size / 2}
              r={outerRadius - index * RING_SPACING}
              strokeWidth={ring.stroke}
              className="stroke-current opacity-15"
            />
            {row.remainingPercent > 0 ? (
              <circle
                cx={ring.size / 2}
                cy={ring.size / 2}
                r={outerRadius - index * RING_SPACING}
                strokeWidth={ring.stroke}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${row.remainingPercent} 100`}
                className={cn(
                  "transition-[stroke-dasharray] duration-500 motion-reduce:transition-none",
                  tone.stroke,
                )}
              />
            ) : null}
          </g>
        ))}
      </svg>
      <span className={cn("absolute flex", small ? "size-2" : ring.iconClassName)}>
        <ProviderIcon
          provider={provider}
          className={cn("size-full", unavailable && "opacity-50")}
        />
        <ProviderAccountDot
          accentColor={instance.raw.accentColor}
          always={account.dotted}
          className={cn("absolute -top-0.5 -right-1 size-1.5 ring-0", small && "size-1 -right-0.5")}
        />
      </span>
    </span>
  );
}

function AccountUsageDetails({ entry }: { entry: UsageEntry }) {
  const { t } = useTranslation();
  const { model, account, rings, snapshot } = entry;
  const { label } = account;
  const provider = account.instance.driver;
  return (
    <div className="space-y-2 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <AppRailUsageRing entry={entry} />
        <span className="min-w-0 flex-1 wrap-anywhere text-ui font-medium text-foreground">
          {label}
        </span>
        {snapshot.planName ? (
          <span className="max-w-1/2 wrap-anywhere text-ui-sm text-muted-foreground">
            {snapshot.planName}
          </span>
        ) : null}
      </div>
      {rings.length > 1 ? (
        <div className="flex items-center gap-3 text-muted-foreground">
          {rings.map(({ row, tone }, index) => (
            <StatusChip key={row.id} dotClassName={tone.dot}>
              {rateLimitWindowDisplayLabel(row.label, t)} ·{" "}
              {index === 0 ? t("common:outer") : t("common:inner")}
            </StatusChip>
          ))}
        </div>
      ) : null}
      <ProviderUsagePanelContent
        provider={provider}
        rateLimits={model.rateLimits}
        usageLines={model.usageLines}
        notice={model.notice}
        emptyMessage={model.emptyMessage}
        isLoading={model.isLoading}
        resetCredits={model.resetCredits}
        resetCreditsSurface="popover"
        showTitle={false}
      />
    </div>
  );
}

export function AppRailUsage({
  onOpenUsageSettings,
  deferUsage = false,
}: {
  onOpenUsageSettings: () => void;
  deferUsage?: boolean;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const settingsQuery = useQuery(serverSettingsQueryOptions());
  const accounts = resolveRailUsageAccounts(
    settings.railUsageInstanceIds ?? settings.railUsageProviders,
    getRailUsageAccounts(
      deriveProviderInstances(settingsQuery.data ?? DEFAULT_SERVER_SETTINGS_VIEW),
      settings.disabledProviders,
      t,
    ),
  );
  const otherUsage = useQuery(
    serverAllProviderUsageQueryOptions({
      enabled: !deferUsage && accounts.some(({ instance }) => instance.driver !== "antigravity"),
      scope: "other",
    }),
  );
  const antigravityUsage = useQuery(
    serverAllProviderUsageQueryOptions({
      enabled: !deferUsage && accounts.some(({ instance }) => instance.driver === "antigravity"),
      scope: "antigravity",
    }),
  );

  const entries = accounts.flatMap((account) => {
    const { driver, instanceId } = account.instance;
    const snapshot = (driver === "antigravity" ? antigravityUsage.data : otherUsage.data)?.find(
      (entry) => entry.provider === driver && (entry.instanceId ?? entry.provider) === instanceId,
    );
    if (!snapshot) return [];
    const entry = railUsageEntry(account, snapshot, settings.railUsageWindow, t);
    return entry ? [entry] : [];
  });
  if (!entries.length) return null;
  return (
    <PreviewCard>
      <PreviewCardTrigger
        {...SIDEBAR_HOVER_CARD_TRIGGER_PROPS}
        render={
          <button
            type="button"
            aria-label={t("common:openUsageSettings", {
              value0: entries.map((entry) => entry.summary.ariaLabel).join(", "),
            })}
            className={cn(
              appRailButtonClassName(false),
              "relative flex shrink-0 items-center justify-center",
            )}
            onClick={onOpenUsageSettings}
          />
        }
      >
        <span className="flex flex-wrap items-center justify-center gap-0.5">
          {entries.map((entry) => (
            <AppRailUsageRing
              key={entry.account.instance.instanceId}
              entry={entry}
              small={entries.length > 1}
            />
          ))}
        </span>
      </PreviewCardTrigger>
      <PreviewCardPopup
        {...SIDEBAR_HOVER_CARD_POPUP_PROPS}
        align="end"
        sideOffset={6}
        className={cn(
          SIDEBAR_HOVER_CARD_SURFACE_CLASS_NAME,
          "max-h-[min(80dvh,var(--available-height))] overflow-y-auto divide-y divide-border",
        )}
      >
        {entries.map((entry) => (
          <AccountUsageDetails key={entry.account.instance.instanceId} entry={entry} />
        ))}
      </PreviewCardPopup>
    </PreviewCard>
  );
}
