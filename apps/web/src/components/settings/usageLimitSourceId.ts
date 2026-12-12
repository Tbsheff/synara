import type { UsageLimitSourceConfigMap, UsageLimitSourceKind } from "@synara/contracts";

export function sourceIdFromUrl(
  url: string,
  sources: UsageLimitSourceConfigMap,
  kind: UsageLimitSourceKind,
): string {
  const saved = Object.entries(sources).find(
    ([, source]) => source.kind === kind && source.url === url,
  );
  if (saved) return saved[0];
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    host = url;
  }
  const slug = host
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = `${kind}-${slug || "source"}`;
  let id = base;
  for (let suffix = 2; id in sources; suffix += 1) {
    id = `${base}-${suffix}`;
  }
  return id;
}
