import { expect, it } from "vitest";

import { readDroppedFiles } from "./NewHubDialog.logic";

const fileEntry = (path: string) => ({
  isDirectory: false,
  fullPath: path,
  file: (resolve: (file: File) => void) => resolve(new File(["x"], path.split("/").at(-1)!)),
});

function folderEntry(path: string, batches: object[][]) {
  return {
    isDirectory: true,
    fullPath: path,
    createReader: () => {
      const pending = [...batches];
      return {
        readEntries: (resolve: (batch: object[]) => void) => resolve(pending.shift() ?? []),
      };
    },
  };
}

it("reads every batch of a dropped folder and keeps each file's folder path", async () => {
  const docs = folderEntry("/brief/docs", [[fileEntry("/brief/docs/brand.md")]]);
  const brief = folderEntry("/brief", [[fileEntry("/brief/a.txt")], [docs]]);
  const items = [brief, fileEntry("/goals.txt")].map((entry) => ({
    webkitGetAsEntry: () => entry,
  }));
  const files = await readDroppedFiles({ items, files: [] } as unknown as DataTransfer);
  expect(files.map((file) => file.webkitRelativePath || file.name)).toEqual([
    "brief/a.txt",
    "brief/docs/brand.md",
    "goals.txt",
  ]);
});
