import * as FS from "node:fs";
import * as Path from "node:path";
import {
  isValidLiveBuildId,
  parseLiveWebBuildManifest,
  resolveLiveWebCurrentDir,
  resolveLiveWebManifestPath,
  resolveLiveWebRoot,
} from "@synara/shared/liveHotSwap";

export type DesktopStaticProtocolResponse =
  | { readonly path: string; readonly headers?: Record<string, string> }
  | { readonly error: -6 };

type PathExists = (path: string) => boolean;

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATE_CACHE_CONTROL = "no-cache";
const ICON_CACHE_CONTROL = "public, max-age=86400";
const ICON_PREFIXES = ["central-icons-reversed/", "central-icons-fill/"] as const;

export function staticProtocolCacheControl(relativePath: string): string {
  const normalized = relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  if (normalized.startsWith("assets/")) return IMMUTABLE_CACHE_CONTROL;
  if (ICON_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return ICON_CACHE_CONTROL;
  return REVALIDATE_CACHE_CONTROL;
}

function isBackendResourcePath(pathname: string): boolean {
  const normalized = Path.posix.normalize(pathname.replaceAll("\\", "/"));
  return ["/api", "/attachments", "/ws", "/v2"].some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function createDesktopStaticProtocolResolver(
  staticRoot: string,
  pathExists: PathExists = FS.existsSync,
): (requestUrl: string, requestMethod?: string) => DesktopStaticProtocolResponse {
  const staticRootResolved = Path.resolve(staticRoot);
  const staticRootPrefix = `${staticRootResolved}${Path.sep}`;
  const fallbackIndex = Path.join(staticRootResolved, "index.html");

  return (requestUrl, requestMethod = "GET") => {
    if (requestMethod !== "GET" && requestMethod !== "HEAD") return { error: -6 };
    try {
      const url = new URL(requestUrl);
      if (isBackendResourcePath(url.pathname)) return { error: -6 };
      const rawPath = decodeURIComponent(url.pathname);
      if (isBackendResourcePath(rawPath)) return { error: -6 };
      const normalizedPath = Path.posix.normalize(rawPath).replace(/^\/+/, "");
      const isAssetRequest = Path.extname(url.pathname).length > 0;

      let candidate = fallbackIndex;
      if (!normalizedPath.includes("..")) {
        const requestedPath = normalizedPath.length > 0 ? normalizedPath : "index.html";
        const resolvedPath = Path.join(staticRootResolved, requestedPath);
        if (Path.extname(resolvedPath)) {
          candidate = resolvedPath;
        } else {
          const nestedIndex = Path.join(resolvedPath, "index.html");
          candidate = pathExists(nestedIndex) ? nestedIndex : fallbackIndex;
        }
      }

      const resolvedCandidate = Path.resolve(candidate);
      const isInRoot =
        resolvedCandidate === fallbackIndex || resolvedCandidate.startsWith(staticRootPrefix);
      if (!isInRoot || !pathExists(resolvedCandidate)) {
        return isAssetRequest ? { error: -6 } : { path: fallbackIndex };
      }

      return { path: resolvedCandidate };
    } catch {
      return { path: fallbackIndex };
    }
  };
}

export interface LiveWebDirResolution {
  readonly dir: string;
  readonly webRoot: string;
  readonly buildId: string;
}

export function resolveValidLiveWebDirSync(repoRoot: string): LiveWebDirResolution | null {
  try {
    const manifestRaw = FS.readFileSync(resolveLiveWebManifestPath(repoRoot), "utf8");
    const manifest = parseLiveWebBuildManifest(JSON.parse(manifestRaw));
    if (!manifest) {
      return null;
    }
    const realWebRoot = FS.realpathSync(resolveLiveWebRoot(repoRoot));
    const realCurrent = FS.realpathSync(resolveLiveWebCurrentDir(repoRoot));
    const webRootPrefix = realWebRoot.endsWith(Path.sep)
      ? realWebRoot
      : `${realWebRoot}${Path.sep}`;
    if (!realCurrent.startsWith(webRootPrefix)) {
      return null;
    }
    const indexStat = FS.statSync(Path.join(realCurrent, "index.html"));
    if (!indexStat.isFile() || indexStat.size <= 0) {
      return null;
    }
    return {
      dir: realCurrent,
      webRoot: realWebRoot,
      buildId: manifest.buildId,
    };
  } catch {
    return null;
  }
}

function resolveRetainedLiveAssetSync(
  webRoot: string,
  normalizedRelativePath: string,
): string | null {
  if (
    !normalizedRelativePath.startsWith("assets/") ||
    normalizedRelativePath.includes("..") ||
    normalizedRelativePath.includes("\0")
  ) {
    return null;
  }
  const webRootPrefix = webRoot.endsWith(Path.sep) ? webRoot : `${webRoot}${Path.sep}`;
  let buildNames: string[];
  try {
    buildNames = FS.readdirSync(webRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && isValidLiveBuildId(entry.name))
      .map((entry) => entry.name)
      .toSorted((a, b) => b.localeCompare(a));
  } catch {
    return null;
  }
  for (const buildName of buildNames) {
    const candidate = Path.join(webRoot, buildName, normalizedRelativePath);
    try {
      const realCandidate = FS.realpathSync(candidate);
      if (!realCandidate.startsWith(webRootPrefix)) {
        continue;
      }
      const stat = FS.statSync(realCandidate);
      if (stat.isFile()) {
        return realCandidate;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export interface HotSwapDesktopStaticProtocolOptions {
  readonly fallbackRoot: string;
  readonly getLiveRepoRoot: () => string | null;
  readonly onIndexServed?: (buildId: string | null) => void;
  readonly pathExists?: PathExists;
  readonly resolveLiveWebDir?: (repoRoot: string) => LiveWebDirResolution | null;
}

function resolveCandidateInRoot(
  activeRoot: string,
  fallbackIndex: string,
  normalizedPath: string,
  pathExists: PathExists,
): string {
  if (normalizedPath.includes("..")) {
    return fallbackIndex;
  }
  const requestedPath = normalizedPath.length > 0 ? normalizedPath : "index.html";
  const resolvedPath = Path.join(activeRoot, requestedPath);
  if (Path.extname(resolvedPath)) {
    return resolvedPath;
  }
  const nestedIndex = Path.join(resolvedPath, "index.html");
  return pathExists(nestedIndex) ? nestedIndex : fallbackIndex;
}

function buildHotSwapResponse(input: {
  readonly servedPath: string;
  readonly relativePath: string;
  readonly fallbackIndex: string;
  readonly activeBuildId: string | null;
  readonly onIndexServed?: (buildId: string | null) => void;
}): DesktopStaticProtocolResponse {
  const normalizedRel = input.relativePath.replaceAll("\\", "/").replace(/^\/+/, "");
  if (normalizedRel === "index.html" || input.servedPath === input.fallbackIndex) {
    input.onIndexServed?.(input.activeBuildId);
  }
  return {
    path: input.servedPath,
    headers: {
      "Cache-Control": staticProtocolCacheControl(normalizedRel),
    },
  };
}

function resolveParsedStaticUrl(
  requestUrl: string,
):
  | { readonly blocked: true }
  | { readonly blocked: false; readonly normalizedPath: string; readonly isAssetRequest: boolean }
  | null {
  try {
    const url = new URL(requestUrl);
    if (isBackendResourcePath(url.pathname)) return { blocked: true };
    const rawPath = decodeURIComponent(url.pathname);
    if (isBackendResourcePath(rawPath)) return { blocked: true };
    return {
      blocked: false,
      normalizedPath: Path.posix.normalize(rawPath).replace(/^\/+/, ""),
      isAssetRequest: Path.extname(url.pathname).length > 0,
    };
  } catch {
    return null;
  }
}

export function createHotSwapDesktopStaticProtocolResolver(
  options: HotSwapDesktopStaticProtocolOptions,
): (requestUrl: string, requestMethod?: string) => DesktopStaticProtocolResponse {
  const fallbackRootResolved = Path.resolve(options.fallbackRoot);
  const pathExists = options.pathExists ?? FS.existsSync;
  const resolveLiveWebDir = options.resolveLiveWebDir ?? resolveValidLiveWebDirSync;

  return (requestUrl, requestMethod = "GET") => {
    if (requestMethod !== "GET" && requestMethod !== "HEAD") return { error: -6 };

    const liveRepoRoot = options.getLiveRepoRoot();
    const live = liveRepoRoot ? resolveLiveWebDir(liveRepoRoot) : null;
    const activeRoot = live ? Path.resolve(live.dir) : fallbackRootResolved;
    const activeBuildId = live ? live.buildId : null;
    const activePrefix = activeRoot.endsWith(Path.sep) ? activeRoot : `${activeRoot}${Path.sep}`;
    const fallbackIndex = Path.join(activeRoot, "index.html");
    const respond = (servedPath: string, relativePath: string) =>
      buildHotSwapResponse({
        servedPath,
        relativePath,
        fallbackIndex,
        activeBuildId,
        ...(options.onIndexServed ? { onIndexServed: options.onIndexServed } : {}),
      });

    const parsed = resolveParsedStaticUrl(requestUrl);
    if (parsed === null) return respond(fallbackIndex, "index.html");
    if (parsed.blocked) return { error: -6 };

    const resolvedCandidate = Path.resolve(
      resolveCandidateInRoot(activeRoot, fallbackIndex, parsed.normalizedPath, pathExists),
    );
    const isInRoot =
      resolvedCandidate === fallbackIndex || resolvedCandidate.startsWith(activePrefix);
    if (isInRoot && pathExists(resolvedCandidate)) {
      return respond(resolvedCandidate, Path.relative(activeRoot, resolvedCandidate));
    }
    if (parsed.isAssetRequest && live && parsed.normalizedPath.startsWith("assets/")) {
      const retained = resolveRetainedLiveAssetSync(live.webRoot, parsed.normalizedPath);
      if (retained) return respond(retained, parsed.normalizedPath);
    }
    return parsed.isAssetRequest ? { error: -6 } : respond(fallbackIndex, "index.html");
  };
}
