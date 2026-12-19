function createSidebarEdgeRowAnchor(rowSelector: string) {
  return {
    getBoundingClientRect: () => {
      const rowEl = document.querySelector<HTMLElement>(rowSelector);
      if (!rowEl) {
        return new DOMRect();
      }
      const rowRect = rowEl.getBoundingClientRect();
      const sidebarEl = rowEl.closest<HTMLElement>('[data-slot="sidebar-container"]');
      const rightEdge = sidebarEl?.getBoundingClientRect().right ?? rowRect.right;
      return new DOMRect(rightEdge, rowRect.top, 0, rowRect.height);
    },
  };
}

const MAX_CACHED_ANCHORS = 512;
const threadHoverCardAnchorCache = new Map<string, ReturnType<typeof createSidebarEdgeRowAnchor>>();
const projectHoverCardAnchorCache = new Map<
  string,
  ReturnType<typeof createSidebarEdgeRowAnchor>
>();

function getOrCreateCachedAnchor(
  cache: Map<string, ReturnType<typeof createSidebarEdgeRowAnchor>>,
  key: string,
  selector: string,
) {
  const existing = cache.get(key);
  if (existing) {
    return existing;
  }
  if (cache.size >= MAX_CACHED_ANCHORS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  const anchor = createSidebarEdgeRowAnchor(selector);
  cache.set(key, anchor);
  return anchor;
}

// Ids are escaped: a remote chat's id carries quotes and brackets (`workspace:["env","id"]`) that would break the selector.
export function createThreadHoverCardAnchor(anchorId: string) {
  return getOrCreateCachedAnchor(
    threadHoverCardAnchorCache,
    anchorId,
    `[data-thread-hover-anchor="${CSS.escape(anchorId)}"]`,
  );
}

export function createProjectHoverCardAnchor(projectId: string) {
  return getOrCreateCachedAnchor(
    projectHoverCardAnchorCache,
    projectId,
    `[data-project-hover-anchor="${CSS.escape(projectId)}"]`,
  );
}

function isWindowsPath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
}

function trimHomePathTrailingSeparators(value: string): string {
  if (value === "/" || /^[A-Za-z]:[\\/]$/u.test(value)) {
    return value;
  }
  return value.replace(/[\\/]+$/u, "");
}

export function abbreviateHomePath(cwd: string, homeDir: string | null): string {
  if (!homeDir) {
    return cwd;
  }

  const normalizedHomeDir = trimHomePathTrailingSeparators(homeDir);
  const windowsStyle = isWindowsPath(normalizedHomeDir) || isWindowsPath(cwd);
  const comparisonCwd = cwd.replaceAll("\\", "/");
  const comparisonHomeDir = normalizedHomeDir.replaceAll("\\", "/");
  const comparableCwd = windowsStyle ? comparisonCwd.toLowerCase() : comparisonCwd;
  const comparableHomeDir = windowsStyle ? comparisonHomeDir.toLowerCase() : comparisonHomeDir;
  const childPrefix = comparableHomeDir.endsWith("/") ? comparableHomeDir : `${comparableHomeDir}/`;

  if (comparableCwd === comparableHomeDir) {
    return "~";
  }
  if (!comparableCwd.startsWith(childPrefix)) {
    return cwd;
  }

  let suffix = cwd.slice(normalizedHomeDir.length);
  if (comparisonHomeDir.endsWith("/") && suffix.length > 0 && !/^[\\/]/u.test(suffix)) {
    suffix = `/${suffix}`;
  }
  return `~${suffix}`;
}
