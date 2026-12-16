import { useMemo, useState } from "react";

import { ChevronRightIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { ArcCopyButton } from "./ArcCopyButton";
import styles from "./ArcJsonViewer.module.css";

function isBranch(value: unknown): value is Record<string, unknown> | readonly unknown[] {
  return typeof value === "object" && value !== null;
}

function branchEntries(
  value: Record<string, unknown> | readonly unknown[],
): ReadonlyArray<readonly [string, unknown]> {
  return Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as const)
    : Object.entries(value);
}

function collectExpandablePaths(
  value: unknown,
  path: string,
  depth: number,
  maxDepth: number,
  out: Set<string>,
) {
  if (!isBranch(value) || depth >= maxDepth) return;
  const entries = branchEntries(value);
  if (entries.length === 0) return;
  out.add(path);
  for (const [key, child] of entries) {
    collectExpandablePaths(child, `${path}.${key}`, depth + 1, maxDepth, out);
  }
}

function JsonPrimitiveValue({ value }: { readonly value: unknown }) {
  if (typeof value === "string") {
    return <span className={styles.valString}>{JSON.stringify(value)}</span>;
  }
  if (typeof value === "number") {
    return <span className={styles.valNumber}>{String(value)}</span>;
  }
  if (typeof value === "boolean") {
    return <span className={styles.valBoolean}>{String(value)}</span>;
  }
  return <span className={styles.valNull}>{value === null ? "null" : String(value)}</span>;
}

function JsonKeyPrefix({ name }: { readonly name?: string | undefined }) {
  if (name === undefined) return null;
  return (
    <>
      <span className={styles.key}>{name}</span>
      <span className={styles.punct}>: </span>
    </>
  );
}

function JsonBranchSummary({
  count,
  isArray,
  closeChar,
}: {
  readonly count: number;
  readonly isArray: boolean;
  readonly closeChar: string;
}) {
  const unit = isArray ? (count === 1 ? "item" : "items") : count === 1 ? "key" : "keys";
  return (
    <>
      {count > 0 ? (
        <span className={styles.preview}>
          {count} {unit}
        </span>
      ) : null}
      <span className={styles.punct}>{closeChar}</span>
    </>
  );
}

function JsonNode({
  name,
  value,
  path,
  expanded,
  onToggle,
}: {
  readonly name?: string | undefined;
  readonly value: unknown;
  readonly path: string;
  readonly expanded: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
}) {
  if (!isBranch(value)) {
    return (
      <div className={styles.row} role="treeitem" aria-selected={false}>
        <span className={styles.toggleSpacer} aria-hidden="true" />
        <JsonKeyPrefix name={name} />
        <JsonPrimitiveValue value={value} />
      </div>
    );
  }

  const isArr = Array.isArray(value);
  const entries = branchEntries(value);
  const isOpen = expanded.has(path);
  const openChar = isArr ? "[" : "{";
  const closeChar = isArr ? "]" : "}";

  return (
    <div className={styles.node} role="treeitem" aria-expanded={isOpen} aria-selected={false}>
      <div className={styles.row}>
        {entries.length > 0 ? (
          <button
            type="button"
            className={cn(styles.toggle, isOpen && styles.toggleOpen)}
            aria-label={isOpen ? `Collapse ${name ?? "root"}` : `Expand ${name ?? "root"}`}
            onClick={() => onToggle(path)}
          >
            <ChevronRightIcon className="size-3" strokeWidth={2} aria-hidden="true" />
          </button>
        ) : (
          <span className={styles.toggleSpacer} aria-hidden="true" />
        )}
        <JsonKeyPrefix name={name} />
        <span className={styles.punct}>{openChar}</span>
        {!isOpen || entries.length === 0 ? (
          <JsonBranchSummary count={entries.length} isArray={isArr} closeChar={closeChar} />
        ) : null}
      </div>
      {isOpen && entries.length > 0 ? (
        <>
          <div className={styles.children} role="group">
            {entries.map(([key, child]) => (
              <JsonNode
                key={key}
                name={isArr ? undefined : key}
                value={child}
                path={`${path}.${key}`}
                expanded={expanded}
                onToggle={onToggle}
              />
            ))}
          </div>
          <div className={styles.row}>
            <span className={styles.toggleSpacer} aria-hidden="true" />
            <span className={styles.punct}>{closeChar}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}

function formatPrettyJson(data: unknown): string {
  try {
    return JSON.stringify(data, null, 2) ?? "null";
  } catch {
    return String(data);
  }
}

export function ArcJsonViewer({
  data,
  defaultExpandDepth: defaultExpandDepthProp,
  className,
}: {
  readonly data: unknown;
  readonly defaultExpandDepth?: number;
  readonly className?: string;
}) {
  const defaultExpandDepth = defaultExpandDepthProp ?? 2;
  const initialExpanded = useMemo(() => {
    const paths = new Set<string>();
    collectExpandablePaths(data, "$", 0, defaultExpandDepth, paths);
    return paths;
  }, [data, defaultExpandDepth]);

  const allExpanded = useMemo(() => {
    const paths = new Set<string>();
    collectExpandablePaths(data, "$", 0, 8, paths);
    return paths;
  }, [data]);

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initialExpanded));
  const prettyJson = useMemo(() => formatPrettyJson(data), [data]);

  const togglePath = (path: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const rootSummary = Array.isArray(data)
    ? `Array (${data.length})`
    : isBranch(data)
      ? `Object (${Object.keys(data).length} keys)`
      : typeof data;

  return (
    <div className={cn(styles.root, className)}>
      <div className={styles.toolbar}>
        <span className={styles.summary}>{rootSummary}</span>
        <div className={styles.actions}>
          {allExpanded.size > 1 ? (
            <button
              type="button"
              className={styles.toolBtn}
              onClick={() =>
                setExpanded(
                  expanded.size >= allExpanded.size ? new Set(["$"]) : new Set(allExpanded),
                )
              }
            >
              {expanded.size >= allExpanded.size ? "Collapse" : "Expand all"}
            </button>
          ) : null}
          <ArcCopyButton value={prettyJson} label="Copy JSON" iconOnly size={13} />
        </div>
      </div>
      <div className={styles.tree} role="tree" aria-label="JSON viewer">
        <JsonNode value={data} path="$" expanded={expanded} onToggle={togglePath} />
      </div>
    </div>
  );
}
