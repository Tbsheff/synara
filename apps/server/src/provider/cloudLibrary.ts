import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { Schema } from "effect";
const decodeFiles = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String, data: Schema.String })),
);

export async function withCloudLibraryFiles<T>(
  cwd: string | undefined,
  body: string,
  files: unknown,
  send: (body: string) => Promise<T>,
) {
  const request = JSON.parse(body);
  if (request.method !== "tools/call" || request.params?.name !== "synara_project_library_add")
    return send(body);
  if (!cwd) throw new Error("Missing cloud workspace");
  const entries = decodeFiles(files);
  const base = posix.basename(request.params.arguments.sourcePath);
  if (!entries.length || entries.length > 512) throw new Error("Invalid cloud Library source");
  const stage = await mkdtemp(join(cwd, ".synara-delivery-"));
  try {
    let size = 0;
    for (const { name, data } of entries) {
      const parts = name.split("/");
      size += data.length;
      if (
        parts[0] !== base ||
        parts.some(
          (part) =>
            !part ||
            part.includes(String.fromCharCode(0)) ||
            /[\\:]/.test(part) ||
            /[. ]$/.test(part) ||
            part.toLowerCase() === ".git",
        ) ||
        size > 9 * 1024 * 1024
      )
        throw new Error("Invalid cloud Library path or size");
      const file = join(stage, ...parts);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.from(data, "base64"), { flag: "wx", mode: 0o600 });
    }
    request.params.arguments.sourcePath = join(stage, base);
    return await send(JSON.stringify(request));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
