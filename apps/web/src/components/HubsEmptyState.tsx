import { useTranslation } from "~/i18n";
import { HubIcon } from "~/lib/icons";
import { Button } from "./ui/button";

export function HubsEmptyState({ onCreate }: { readonly onCreate: () => void }) {
  const { t } = useTranslation();

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-6 pb-16 text-center">
      <HubIcon className="mb-2 size-5 text-muted-foreground" aria-hidden />
      <p className="text-ui-lg font-medium text-foreground">{t("common:noHubsYet")}</p>
      <p className="max-w-sm text-ui text-pretty text-muted-foreground">
        {t("workspace:hubsEmptyHint")}
      </p>
      <Button size="sm" className="mt-3" onClick={onCreate}>
        {t("workspace:newHub")}
      </Button>
    </main>
  );
}
