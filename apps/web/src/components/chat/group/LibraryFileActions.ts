import { isSupportedLocalPreviewFilePath } from "@synara/shared/localPreviewFiles";

import { toastManager } from "~/components/ui/toast";
import { copyTextToClipboard } from "~/hooks/useCopyToClipboard";
import { t } from "~/i18n";
import { buildLocalImageUrl } from "~/lib/localImageUrls";
import { settleAttempt } from "~/lib/settle";
import { readNativeApi } from "~/nativeApi";

export const isLibraryMediaPath = (relativePath: string) =>
  isSupportedLocalPreviewFilePath(relativePath);

const BINARY_EXTENSION =
  /\.(7z|bin|bz2|class|db|dmg|docx?|eot|exe|gz|iso|jar|key|numbers|odp|ods|odt|otf|pages|pkg|pptx?|psd|rar|sketch|sqlite3?|tar|tgz|ttf|wasm|woff2?|xlsx?|xz|zip)$/i;

export const isLibraryBinaryPath = (relativePath: string) => BINARY_EXTENSION.test(relativePath);

async function readLibraryText(root: string, relativePath: string): Promise<string> {
  const api = readNativeApi();
  if (!api) throw new Error(t("workspace:libraryFileTooLarge"));
  const read = await api.projects.readFile({ cwd: root, relativePath });
  if (read.truncated) throw new Error(t("workspace:libraryFileTooLarge"));
  return read.contents;
}

function saveAs(fileName: string, href: string) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.click();
}

function reportFailure(title: string) {
  return (cause: unknown) => {
    toastManager.add({
      type: "error",
      title,
      ...(cause instanceof Error ? { description: cause.message } : {}),
    });
  };
}

export async function downloadLibraryFile(root: string, relativePath: string, name: string) {
  if (isLibraryMediaPath(relativePath)) {
    saveAs(
      name,
      buildLocalImageUrl({
        src: relativePath,
        canonicalPath: relativePath,
        cwd: root,
        download: true,
      }),
    );
    return;
  }
  await settleAttempt(
    async () => {
      const url = URL.createObjectURL(new Blob([await readLibraryText(root, relativePath)]));
      saveAs(name, url);
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    reportFailure(t("workspace:libraryDownloadFailed", { value0: name })),
  );
}

export async function copyLibraryFile(root: string, relativePath: string, name: string) {
  await settleAttempt(
    async () => {
      await copyTextToClipboard(await readLibraryText(root, relativePath));
      toastManager.add({ type: "success", title: t("workspace:libraryCopied") });
    },
    reportFailure(t("workspace:libraryCopyFailed", { value0: name })),
  );
}

export async function copyLibraryPath(root: string, relativePath: string, name: string) {
  await settleAttempt(
    async () => {
      await copyTextToClipboard(`${root.replace(/\/+$/, "")}/${relativePath}`);
      toastManager.add({ type: "success", title: t("workspace:libraryCopied") });
    },
    reportFailure(t("workspace:libraryCopyFailed", { value0: name })),
  );
}
