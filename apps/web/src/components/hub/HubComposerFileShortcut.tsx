import { useEffect, useRef, type RefObject } from "react";

import { useTranslation } from "~/i18n";
import { isMacNavigatorPlatform } from "~/lib/utils";

export function HubComposerFileShortcut({
  formRef,
  onAddFiles,
}: {
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly onAddFiles: (files: File[]) => void;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const primary = isMacNavigatorPlatform() ? event.metaKey : event.ctrlKey;
      if (event.defaultPrevented || !primary || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "u") return;
      if (!(event.target instanceof Node) || !formRef.current?.contains(event.target)) return;
      event.preventDefault();
      inputRef.current?.click();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [formRef]);
  return (
    <input
      ref={inputRef}
      type="file"
      multiple
      hidden
      aria-label={t("workspace:hubComposerAddFiles")}
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        if (files.length > 0) onAddFiles(files);
      }}
    />
  );
}
