import type { UsageLimitSourceConfigMap, UsageLimitSourceKind } from "@synara/contracts";
import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "~/i18n";
import { ensureNativeApi } from "~/nativeApi";
import { serverQueryKeys } from "~/lib/serverReactQuery";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  dialogFieldLabelClassName,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { sourceIdFromUrl } from "./usageLimitSourceId";

export function AddUsageLimitSourceDialog({
  open,
  onOpenChange,
  kind,
  sources,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly kind: UsageLimitSourceKind;
  readonly sources: UsageLimitSourceConfigMap;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [managementKey, setManagementKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const http = kind === "http";
  const trimmedUrl = url.trim();
  const trimmedKey = managementKey.trim();
  const endpoint = parseSourceUrl(trimmedUrl);
  const canSave =
    !saving &&
    endpoint !== null &&
    (http || trimmedKey.length > 0);

  const reset = () => {
    setLabel("");
    setUrl("");
    setManagementKey("");
    setFailed(false);
    setSaving(false);
  };

  const save = async () => {
    if (!canSave || endpoint === null) return;
    setSaving(true);
    setFailed(false);
    const id = sourceIdFromUrl(trimmedUrl, sources, kind);
    try {
      const next = await ensureNativeApi().server.updateSettings({
        usageLimitSources: {
          [id]: {
            kind,
            ...(label.trim() ? { label: label.trim() } : {}),
            url: trimmedUrl,
            managementKey: trimmedKey,
            enabled: true,
          },
        },
      });
      queryClient.setQueryData(serverQueryKeys.settings(), next);
      await queryClient.invalidateQueries({ queryKey: usageLimitSourceQueryKey });
      reset();
      onOpenChange(false);
    } catch {
      setSaving(false);
      setFailed(true);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {http ? t("settings:usageProvidersAddHttpTitle") : t("settings:usageProvidersAddHubTitle")}
          </DialogTitle>
          <DialogDescription>
            {http
              ? t("settings:usageProvidersHttpDescription")
              : t("settings:usageProvidersHubDescription")}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className="block space-y-1">
              <span className={dialogFieldLabelClassName}>
                {http ? t("settings:usageProvidersEndpointUrl") : t("settings:usageProvidersHubUrl")}
              </span>
              <Input
                size="sm"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder={http ? "https://quota.example.com/v1" : "http://127.0.0.1:8317"}
                spellCheck={false}
                autoFocus
              />
            </label>
            <label className="block space-y-1">
              <span className={dialogFieldLabelClassName}>
                {http
                  ? t("settings:usageProvidersBearer")
                  : t("settings:usageProvidersManagementKey")}
              </span>
              <Input
                size="sm"
                type="password"
                value={managementKey}
                onChange={(event) => setManagementKey(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="block space-y-1">
              <span className={dialogFieldLabelClassName}>{t("settings:usageProvidersLabel")}</span>
              <Input
                size="sm"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t("settings:usageProvidersLabelPlaceholder")}
              />
            </label>
            {failed ? (
              <p className="text-ui-sm text-destructive">{t("settings:usageProvidersSaveFailed")}</p>
            ) : null}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
          >
            {t("common:form_cancel")}
          </Button>
          <Button type="submit" form={formId} disabled={!canSave}>
            {http ? t("settings:usageProvidersAddSourceAction") : t("settings:usageProvidersAddHubAction")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export const usageLimitSourceQueryKey = ["server", "usageLimitSources"] as const;

function parseSourceUrl(value: string): URL | null {
  if (value.length === 0) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}
