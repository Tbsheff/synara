import { useTranslation } from "~/i18n";
import { HubIcon, PlusIcon } from "~/lib/icons";
import { Button } from "./ui/button";

export function HubsEmptyState({ onCreate }: { readonly onCreate: () => void }) {
  const { t } = useTranslation();

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-6 pb-16 text-center">
      <span
        aria-hidden
        className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] text-muted-foreground shadow-[0_0_0_1px_var(--border)]"
      >
        <HubIcon className="size-5" aria-hidden />
      </span>
      <p className="text-ui-lg font-medium text-balance text-foreground">{t("common:noHubsYet")}</p>
      <p className="max-w-sm text-ui text-pretty text-muted-foreground">
        {t("workspace:hubsEmptyHint")}
      </p>
      <Button size="sm" className="mt-3" onClick={onCreate}>
        <PlusIcon />
        {t("workspace:newHub")}
      </Button>
    </main>
  );
}
