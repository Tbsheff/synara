// FILE: watchGateProbes.ts
// Purpose: Reads a heartbeat watch gate's current value: a PR through the pull request service,
//          a branch head through the git layer, a public HTTPS URL through the outbound HTTP
//          client. Nothing here runs a command the gate's author chose: git gets fixed argument
//          lists with a validated branch and a configured remote's name, never a URL or option.
// Layer: Automation (I/O behind injected dependencies, so each probe is tested with fakes)
// Exports: makeWatchGateEvaluator, WatchGateEvaluator, WatchGateProbeDependencies

import { createHash } from "node:crypto";

import type {
  AutomationDefinition,
  AutomationWatchGate,
  ProjectId,
  PullRequestDetail,
} from "@synara/contracts";
import { outboundHttp } from "@synara/shared/outboundHttp";
import { Duration, Effect, Option } from "effect";

import type { ExecuteGitInput, ExecuteGitResult } from "../git/Services/GitCore.ts";
import {
  branchHeadGateValue,
  prChecksGateValue,
  urlGateValue,
  type WatchGateObservation,
} from "./watchGate.ts";

const PROBE_TIMEOUT_MS = 30_000;
const URL_TIMEOUT_MS = 15_000;
const URL_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const GIT_TIMEOUT_MS = 20_000;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

export interface WatchGateProject {
  readonly id: ProjectId;
  readonly workspaceRoot: string;
}

type Crew = NonNullable<Extract<AutomationWatchGate, { type: "pr-checks" }>["crew"]>;
export interface WatchGateProbeDependencies {
  readonly crewCheckout?: (
    crew: Crew,
    projectId: ProjectId,
  ) => Effect.Effect<string | null, unknown>;
  /** The automation's project first, then the projects linked to it (a Hub's repositories). */
  readonly projectsFor: (
    projectId: ProjectId,
  ) => Effect.Effect<ReadonlyArray<WatchGateProject>, unknown>;
  /** A PR's detail for a project that owns its repository; absent when PRs are unavailable. */
  readonly readPullRequest?: (input: {
    readonly projectId: ProjectId;
    readonly repository: string;
    readonly number: number;
  }) => Effect.Effect<PullRequestDetail, unknown>;
  readonly execGit: (input: ExecuteGitInput) => Effect.Effect<ExecuteGitResult, unknown>;
  readonly fetchUrl?: (
    url: string,
  ) => Promise<{ readonly status: number; readonly body: Uint8Array }>;
}

export type WatchGateEvaluator = (
  definition: Pick<AutomationDefinition, "id" | "projectId"> &
    Partial<Pick<AutomationDefinition, "targetThreadId">>,
  gate: AutomationWatchGate,
) => Effect.Effect<WatchGateObservation>;

const fail = (error: string): WatchGateObservation => ({ ok: false, error });

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : "unknown error";

async function fetchPublicUrl(url: string) {
  const response = await outboundHttp.request({
    policy: {
      service: "automation-watch-gate",
      allowedOrigins: [new URL(url).origin],
      timeoutMs: URL_TIMEOUT_MS,
      maxRequestBytes: 0,
      maxResponseBytes: URL_MAX_RESPONSE_BYTES,
      maxRedirects: 3,
      maxConcurrent: 4,
      maxQueued: 16,
      requirePublicAddress: true,
    },
    url,
    headers: { Accept: "*/*" },
  });
  return { status: response.status, body: response.body };
}

export function makeWatchGateEvaluator(deps: WatchGateProbeDependencies): WatchGateEvaluator {
  const fetchUrl = deps.fetchUrl ?? fetchPublicUrl;

  const git = (cwd: string, args: ReadonlyArray<string>) =>
    deps.execGit({
      operation: "automation.watchGate",
      cwd,
      args,
      allowNonZeroExit: true,
      timeoutMs: GIT_TIMEOUT_MS,
      maxOutputBytes: 64 * 1024,
      outputMode: "truncate",
      env: { GIT_TERMINAL_PROMPT: "0" },
    });

  const crewChange = (detail: PullRequestDetail, crew: Crew, checkout: string) =>
    Effect.gen(function* () {
      const head = detail.commits.at(-1)?.oid;
      if (detail.state !== "open" || detail.headBranch !== crew.branch || !head || !SHA.test(head))
        return fail("The PR no longer matches the crew branch.");
      const branch = yield* git(checkout, ["symbolic-ref", "--short", "HEAD"]);
      const local = yield* git(checkout, ["rev-parse", "--verify", "HEAD"]);
      if (
        branch.code !== 0 ||
        branch.stdout.trim() !== crew.branch ||
        local.code !== 0 ||
        local.stdout.trim() !== head
      )
        return fail("The crew checkout no longer matches the PR head.");
      if (detail.commentsIncomplete || detail.commentsTruncated)
        return fail("The PR review history is incomplete.");
      const reviews = detail.comments
        .filter(
          (comment) =>
            comment.kind === "review-comment" ||
            (comment.kind === "review" && comment.reviewState !== "APPROVED"),
        )
        .map((comment) => [comment.id, comment.updatedAt ?? comment.createdAt])
        .toSorted();
      const review = createHash("sha256")
        .update(JSON.stringify(reviews))
        .digest("hex")
        .slice(0, 20);
      const failure = prChecksGateValue(detail).checks?.startsWith("failing") ? head : "";
      return { ok: true, value: { review, failure } } as const;
    });

  const prChecks = (
    definition: Parameters<WatchGateEvaluator>[0],
    gate: Extract<AutomationWatchGate, { type: "pr-checks" }>,
  ) =>
    Effect.gen(function* () {
      const readPullRequest = deps.readPullRequest;
      if (!readPullRequest) return fail("Pull requests are unavailable.");
      const crew = gate.crew;
      const checkout =
        crew && definition.targetThreadId === crew.threadId && deps.crewCheckout
          ? yield* deps.crewCheckout(crew, definition.projectId)
          : null;
      if (crew && !checkout) return fail("The crew thread is not available for follow-up.");
      const projects = yield* deps.projectsFor(definition.projectId);
      let lastError = "No project of this automation owns that repository.";
      // The first project whose repositories include it; the service checks ownership.
      for (const project of projects) {
        const detail = yield* readPullRequest({
          projectId: project.id,
          repository: gate.repository,
          number: gate.number,
        }).pipe(
          Effect.map((value) => ({ ok: true as const, value })),
          Effect.catch((error) => Effect.succeed({ ok: false as const, error: errorText(error) })),
        );
        if (detail.ok && crew && checkout) return yield* crewChange(detail.value, crew, checkout);
        if (detail.ok) return { ok: true, value: prChecksGateValue(detail.value) } as const;
        lastError = detail.error;
      }
      return fail(lastError);
    });

  const branchHeadIn = (
    project: WatchGateProject,
    gate: Extract<AutomationWatchGate, { type: "branch-head" }>,
  ) =>
    Effect.gen(function* () {
      const ref = `refs/heads/${gate.branch}`;
      if (!gate.remote) {
        const result = yield* git(project.workspaceRoot, [
          "rev-parse",
          "--verify",
          "--quiet",
          `${ref}^{commit}`,
        ]);
        const sha = result.stdout.trim();
        return result.code === 0 && SHA.test(sha)
          ? ({ ok: true, value: branchHeadGateValue(sha) } as const)
          : fail(`Branch ${gate.branch} was not found.`);
      }
      // Only a remote the repository already has: never a URL the gate's author typed.
      const remotes = yield* git(project.workspaceRoot, ["remote"]);
      const known = remotes.stdout.split("\n").map((line) => line.trim());
      if (remotes.code !== 0 || !known.includes(gate.remote)) {
        return fail(`Remote ${gate.remote} is not configured.`);
      }
      const result = yield* git(project.workspaceRoot, ["ls-remote", gate.remote, ref]);
      if (result.code !== 0)
        return fail(`Could not read ${gate.remote}: git exited ${result.code}.`);
      const line = result.stdout
        .split("\n")
        .map((entry) => entry.trim().split(/\s+/))
        .find((fields) => fields[1] === ref);
      const sha = line?.[0] ?? "";
      return SHA.test(sha)
        ? ({ ok: true, value: branchHeadGateValue(sha) } as const)
        : fail(`Branch ${gate.branch} was not found on ${gate.remote}.`);
    });

  const branchHead = (
    definition: Pick<AutomationDefinition, "projectId">,
    gate: Extract<AutomationWatchGate, { type: "branch-head" }>,
  ) =>
    Effect.gen(function* () {
      const projects = yield* deps.projectsFor(definition.projectId);
      const candidates = gate.projectId
        ? projects.filter((project) => project.id === gate.projectId)
        : projects;
      if (candidates.length === 0) {
        return fail("That project is not this automation's project or linked to it.");
      }
      let last: WatchGateObservation = fail(`Branch ${gate.branch} was not found.`);
      for (const project of candidates) {
        last = yield* branchHeadIn(project, gate);
        if (last.ok) return last;
      }
      return last;
    });

  const url = (gate: Extract<AutomationWatchGate, { type: "url" }>) =>
    Effect.tryPromise({
      try: () => fetchUrl(gate.url),
      catch: (error) => error,
    }).pipe(
      Effect.map(
        ({ status, body }): WatchGateObservation => ({
          ok: true,
          value: urlGateValue(status, createHash("sha256").update(body).digest("hex")),
        }),
      ),
      Effect.catch((error) => Effect.succeed(fail(`Could not read the URL: ${errorText(error)}`))),
    );

  return (definition, gate) => {
    const probe: Effect.Effect<WatchGateObservation, unknown> =
      gate.type === "pr-checks"
        ? prChecks(definition, gate)
        : gate.type === "branch-head"
          ? branchHead(definition, gate)
          : url(gate);
    return probe.pipe(
      Effect.timeoutOption(Duration.millis(PROBE_TIMEOUT_MS)),
      Effect.map((result) => (Option.isSome(result) ? result.value : fail("The check timed out."))),
      Effect.catch((error) => Effect.succeed(fail(errorText(error)))),
    );
  };
}
