import {
  DEFAULT_SERVER_SETTINGS_VIEW,
  type UsageLimitSourceAccountSnapshot,
  type UsageLimitSourceSnapshot,
} from "@synara/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ProviderUsageLimitRows } from "~/components/ProviderUsageLimitRows";
import { ProviderIcon } from "~/components/ProviderIcon";
import { useTranslation } from "~/i18n";
import { PlusIcon } from "~/lib/icons";
import { deriveProviderUsageDisplayRows } from "~/lib/providerUsageDisplay";
import { ensureNativeApi } from "~/nativeApi";
import { serverQueryKeys, serverSettingsQueryOptions } from "~/lib/serverReactQuery";
import { Button } from "../ui/button";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { AddUsageLimitSourceDialog, usageLimitSourceQueryKey } from "./AddUsageLimitSourceDialog";
import {
  SettingsCard,
  SettingsEmptyState,
  SettingsListRow,
  SettingsSectionShell,
} from "./SettingsPanelPrimitives";

export function UsageProviderSettings() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(serverSettingsQueryOptions());
  const sources = (settingsQuery.data ?? DEFAULT_SERVER_SETTINGS_VIEW).usageLimitSources;
  const entries = Object.entries(sources);
  const readings = useQuery({
    queryKey: usageLimitSourceQueryKey,
    queryFn: () => ensureNativeApi().server.listUsageLimitSources({}),
    enabled: entries.length > 0,
    refetchInterval: 30_000,
  });
  const byId = new Map((readings.data?.sources ?? []).map((source) => [source.id, source]));
  const [adding, setAdding] = useState<"cliproxy" | "http" | null>(null);

  return (
    <>
      <SettingsSectionShell
        id="usage-providers"
        title="settings:usageProviders"
        action={
          <div className="flex gap-2">
            <Button size="xs" variant="outline" onClick={() => setAdding("cliproxy")}>
              <PlusIcon className="size-3" aria-hidden />
              {t("settings:usageProvidersAddHub")}
            </Button>
            <Button size="xs" variant="outline" onClick={() => setAdding("http")}>
              <PlusIcon className="size-3" aria-hidden />
              {t("settings:usageProvidersAddHttp")}
            </Button>
          </div>
        }
      >
        <p className="text-ui text-muted-foreground">{t("settings:usageProvidersHubDescription")}</p>
        {entries.length === 0 ? (
          <SettingsEmptyState layout="status">{t("settings:usageProvidersEmpty")}</SettingsEmptyState>
        ) : (
          <SettingsCard>
            {entries.map(([id, source]) => {
              const kindLabel =
                source.kind === "http"
                  ? t("settings:usageProvidersHttp")
                  : t("settings:usageProvidersCliProxy");
              const label = source.label?.trim() || source.url;
              const reading = byId.get(id);
              return (
                <SettingsListRow
                  key={id}
                  align="start"
                  title={label}
                  description={
                    <div className="space-y-2">
                      <span className="block break-all">
                        {source.enabled
                          ? kindLabel
                          : t("settings:usageProvidersDisabled", { value0: kindLabel })}
                        {label !== source.url ? ` · ${source.url}` : ""}
                      </span>
                      {readings.isPending && reading === undefined ? (
                        <span className="block">{t("settings:usageProvidersReading")}</span>
                      ) : reading ? (
                        <SourceReading snapshot={reading} />
                      ) : null}
                    </div>
                  }
                  actions={
                    <RemoveUsageProviderButton
                      label={label}
                      onConfirm={async () => {
                        const next = await ensureNativeApi().server.updateSettings({
                          usageLimitSources: { [id]: null },
                        });
                        queryClient.setQueryData(serverQueryKeys.settings(), next);
                        await queryClient.invalidateQueries({ queryKey: usageLimitSourceQueryKey });
                      }}
                    />
                  }
                />
              );
            })}
          </SettingsCard>
        )}
      </SettingsSectionShell>
      {adding ? (
        <AddUsageLimitSourceDialog
          open
          kind={adding}
          sources={sources}
          onOpenChange={(open) => {
            if (!open) setAdding(null);
          }}
        />
      ) : null}
    </>
  );
}

function SourceReading({ snapshot }: { readonly snapshot: UsageLimitSourceSnapshot }) {
  const { t } = useTranslation();
  if (snapshot.error) {
    return <p className="text-ui-sm text-destructive">{snapshot.error}</p>;
  }
  if (snapshot.accounts.length === 0) {
    return <p>{t("settings:usageProvidersNoAccounts")}</p>;
  }
  return (
    <div className="space-y-3">
      {snapshot.accounts.map((account) => (
        <SourceAccount key={account.id} account={account} checkedAt={snapshot.checkedAt} />
      ))}
      {snapshot.unreadProviders && snapshot.unreadProviders.length > 0 ? (
        <p>{t("settings:usageProvidersUnread", { value0: snapshot.unreadProviders.join(", ") })}</p>
      ) : null}
    </div>
  );
}

function SourceAccount({
  account,
  checkedAt,
}: {
  readonly account: UsageLimitSourceAccountSnapshot;
  readonly checkedAt: string;
}) {
  const { t } = useTranslation();
  const rows = deriveProviderUsageDisplayRows(
    [
      {
        provider: account.driver ?? "hub",
        updatedAt: checkedAt,
        limits: account.windows.map((window) => ({
          window: window.label,
          usedPercent: window.usedPercent,
          ...(window.resetsAt ? { resetsAt: window.resetsAt } : {}),
          ...(window.windowDurationMins !== undefined
            ? { windowDurationMins: window.windowDurationMins }
            : {}),
        })),
      },
    ],
    t,
  );
  return (
    <div className="space-y-1.5">
      <div className="flex min-w-0 items-center gap-2">
        {account.driver ? <ProviderIcon provider={account.driver} className="size-3.5" /> : null}
        <span className="truncate text-foreground">{account.label}</span>
        {account.plan ? <span className="shrink-0 text-muted-foreground">{account.plan}</span> : null}
      </div>
      {account.detail ? <p>{account.detail}</p> : null}
      {rows.length > 0 ? <ProviderUsageLimitRows rows={rows} surface="settings" /> : null}
    </div>
  );
}

function RemoveUsageProviderButton({
  label,
  onConfirm,
}: {
  readonly label: string;
  readonly onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        {t("settings:usageProvidersRemove")}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings:usageProvidersRemoveTitle", { value0: label })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings:usageProvidersRemoveBody")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {t("common:form_cancel")}
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={removing}
              onClick={() => {
                setRemoving(true);
                void onConfirm().finally(() => {
                  setRemoving(false);
                  setOpen(false);
                });
              }}
            >
              {t("settings:usageProvidersRemove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
