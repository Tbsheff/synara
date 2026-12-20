import type { HubWorkItem, ProjectDocumentRevision } from "@synara/contracts";

const ignored = new Set(
  "the and for with from this that what how are can you our please have about".split(" "),
);

function terms(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((word) => !ignored.has(word)),
  );
}

export function contextRanker(message: string, assignment: string, objective: string) {
  const current = terms(message.slice(-4000));
  const task = terms(assignment);
  const goal = terms(objective.slice(0, 1000));
  return (text: string) => {
    let score = 0;
    for (const word of terms(text)) {
      if (current.has(word)) score += 8;
      if (task.has(word)) score += 4;
      if (goal.has(word)) score += 1;
    }
    return score;
  };
}

type Rank = ReturnType<typeof contextRanker>;

export function contextExcerpt(text: string, limit: number, rank: Rank) {
  const safe = text.replace(/[\r\u2028\u2029]/g, "\n").replace(/^[ \t]*##(?!#)/gm, "> ##");
  if (safe.length <= limit) return safe;
  const marker = "[truncated]";
  const width = limit - marker.length * 2;
  if (width < 2) return marker.slice(0, Math.max(0, limit));
  let best = 0;
  let start = 0;
  for (let offset = 0; offset < safe.length; offset += Math.floor(width / 2)) {
    const score = rank(safe.slice(offset, offset + width));
    if (score > best) {
      best = score;
      start = offset;
    }
  }
  return (
    (start ? marker : "") +
    safe.slice(start, start + width) +
    (start + width < safe.length ? marker : "")
  );
}

export function contextDocuments(
  documents: readonly ProjectDocumentRevision[],
  rank: Rank,
  limit: number,
) {
  return documents
    .filter((doc) => doc.content.trim())
    .map((doc) => ({
      doc,
      score: rank(doc.logicalPath + " " + doc.content),
    }))
    .toSorted(
      (a, b) =>
        b.score - a.score ||
        b.doc.createdAt.localeCompare(a.doc.createdAt) ||
        a.doc.logicalPath.localeCompare(b.doc.logicalPath),
    )
    .slice(0, limit)
    .map(({ doc }) =>
      JSON.stringify({
        path: doc.logicalPath,
        revision: doc.revision,
        updated: doc.createdAt,
        author: doc.authorKind,
        thread: doc.authorThreadId,
        excerpt: contextExcerpt(doc.content.trim(), 900, rank),
      }),
    )
    .join("\n");
}

export function contextProgress(items: readonly HubWorkItem[], rank: Rank) {
  return items
    .map((item) => {
      const active = !["completed", "cancelled", "failed"].includes(item.state);
      const detail = active
        ? item.progress?.summary ||
          item.progress?.steps.map((step) => step.status + " " + step.text).join(", ")
        : item.resultSummary;
      return { item, active, score: rank(item.title + " " + (detail ?? "")), detail };
    })
    .filter((row) => row.active || row.score > 0)
    .toSorted(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        b.score - a.score ||
        b.item.updatedAt.localeCompare(a.item.updatedAt),
    )
    .slice(0, 6)
    .map(({ item, detail }) =>
      JSON.stringify({
        id: item.id,
        thread: item.workerThreadId,
        state: item.state,
        updated: item.updatedAt,
        title: item.title,
        detail: detail ? contextExcerpt(detail, 400, rank) : undefined,
      }),
    )
    .join("\n");
}
