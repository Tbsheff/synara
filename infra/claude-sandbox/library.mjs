import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";

export async function libraryFiles(cwd, body) {
  const request = JSON.parse(body);
  if (request.method !== "tools/call" || request.params?.name !== "synara_project_library_add")
    return;
  const root = await realpath(cwd);
  const source = resolve(root, request.params.arguments.sourcePath);
  const path = relative(root, source);
  if (
    !path ||
    path.startsWith("../") ||
    path === ".." ||
    path.split("/").includes(".git") ||
    (await realpath(source)) !== source
  )
    throw new Error("Invalid source");
  const files = [];
  let size = 0;
  async function visit(file, name) {
    const stat = await lstat(file);
    if (stat.isDirectory()) {
      for (const entry of await readdir(file)) {
        if (entry !== ".git") await visit(join(file, entry), name + "/" + entry);
      }
      return;
    }
    size += stat.size;
    if (!stat.isFile() || size > 6 * 1024 * 1024 || files.length >= 512)
      throw new Error("Invalid file");
    files.push({ name, data: await readFile(file, "base64") });
  }
  await visit(source, basename(source));
  if (!files.length) throw new Error("Empty source");
  return files;
}
