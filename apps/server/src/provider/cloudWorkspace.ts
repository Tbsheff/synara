import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseGitHubRepositoryNameWithOwnerFromRemoteUrl } from "@synara/shared/githubRepository";
import { Option, Schema } from "effect";
import { stableGatewayDigest } from "../agentGateway/creationUtils.ts";

const Settings = Schema.Struct({
  endpoint: Schema.String.check(Schema.isPattern(/^wss:\/\/[a-z0-9.-]+$/)),
  token: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{32,}$/)),
  hubId: Schema.NonEmptyString,
  projectId: Schema.NonEmptyString,
  repository: Schema.String.check(Schema.isPattern(/^[\w-]+\/[\w-][\w.-]*$/)),
  allowCloudPrompts: Schema.Literal(true),
});
const Binding = Schema.Struct({
  route: Schema.String,
  commit: Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/)),
  branch: Schema.String.check(Schema.isPattern(/^[\w-]+\/[a-f0-9]{8}$/)),
  cwd: Schema.String,
});
const decodeSettings = Schema.decodeOption(Schema.fromJsonString(Settings));
const decodeBinding = Schema.decodeSync(Schema.fromJsonString(Binding));

async function readSettings(dir: string) {
  const raw = await readFile(join(dir, "cloud-worker.json"), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    },
  );
  if (raw === null) return null;
  const decoded = decodeSettings(raw);
  if (Option.isNone(decoded))
    throw new Error("Invalid cloud-worker.json. Check the cloud worker settings.");
  const { token, ...policy } = decoded.value;
  return { ...policy, token, route: stableGatewayDigest(policy) };
}

export async function selectCloudRoute(
  dir: string,
  input: {
    environment?: string | undefined;
    provider: string;
    instanceId?: string | undefined;
    hubId: string;
    projectId: string;
    hasAttachments: boolean;
  },
) {
  if (
    input.environment !== undefined ||
    input.provider !== "claudeAgent" ||
    (input.instanceId !== undefined && input.instanceId !== input.provider) ||
    input.hasAttachments
  )
    return undefined;
  const settings = await readSettings(dir);
  return settings && settings.hubId === input.hubId && settings.projectId === input.projectId
    ? settings.route
    : undefined;
}

export const isCloudWorker = (id: string) => id.startsWith("agent-cloud-");

function bindingPath(dir: string, id: string) {
  if (!/^agent-cloud-[a-f0-9]{32}$/.test(id)) throw new Error("Invalid cloud worker ID.");
  return join(dir, id + ".json");
}

async function requireRoute(dir: string, route: string) {
  const settings = await readSettings(dir);
  if (!settings || settings.route !== route)
    throw new Error(
      "Cloud worker access changed. Restore the approved settings or create a new local task.",
    );
  return settings;
}

export async function bindCloudWorker(
  dir: string,
  id: string,
  binding: typeof Binding.Type,
  origin: string,
) {
  const settings = await requireRoute(dir, binding.route);
  if (parseGitHubRepositoryNameWithOwnerFromRemoteUrl(origin) !== settings.repository)
    throw new Error("Cloud worker requires the approved GitHub origin.");
  const data = JSON.stringify(binding);
  decodeBinding(data);
  const path = bindingPath(dir, id);
  try {
    await writeFile(path, data, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "EEXIST" ||
      (await readFile(path, "utf8")) !== data
    )
      throw new Error("Could not reserve this cloud workspace.", { cause: error });
  }
}

export async function resolveCloudWorker(dir: string, id: string, cwd: string | undefined) {
  const binding = decodeBinding(await readFile(bindingPath(dir, id), "utf8"));
  if (binding.cwd !== cwd) throw new Error("Cloud worker checkout changed.");
  const settings = await requireRoute(dir, binding.route);
  return {
    endpoint: settings.endpoint + "/" + id,
    token: settings.token,
    repository: settings.repository,
    commit: binding.commit,
    branch: binding.branch,
  };
}
export type CloudWorker = Awaited<ReturnType<typeof resolveCloudWorker>>;
