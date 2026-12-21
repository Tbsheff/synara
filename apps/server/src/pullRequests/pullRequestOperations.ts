import os from "node:os";
import type { OrchestrationProject, ProjectId, PullRequestDetail } from "@synara/contracts";
import { githubAvatarUrlForLogin } from "@synara/shared/githubAvatar";
import { Effect } from "effect";

import type { GitHubCliShape } from "../git/Services/GitHubCli";
import type { ProjectPullRequestPinsShape } from "../persistence/Services/ProjectPullRequestPins";
import { isPullRequestMergeMethodAllowed } from "../pullRequests.logic";
import type { PullRequestServiceShape } from "./Services/PullRequestService";

type PullRequestOperations = Pick<
  PullRequestServiceShape,
  "detail" | "diff" | "action" | "comment" | "editTitle" | "setPinned" | "updateBranch"
>;

const READ_ONLY_MERGE_CAPABILITIES: PullRequestDetail["mergeCapabilities"] = {
  merge: false,
  squash: false,
  rebase: false,
  deleteBranchOnMerge: false,
};

export function makePullRequestOperations(dependencies: {
  github: GitHubCliShape;
  pins: ProjectPullRequestPinsShape;
  findProject: (projectId: ProjectId) => Effect.Effect<OrchestrationProject, unknown>;
  findProjectByRepository?: (
    repository: string,
  ) => Effect.Effect<
    { readonly project: OrchestrationProject | null; readonly repository: string },
    unknown
  >;
  fallbackCwd?: string;
  validateRepository: (repository: string) => Effect.Effect<string, Error>;
  validateProjectRepository: (
    project: OrchestrationProject,
    repository: string,
  ) => Effect.Effect<string, unknown>;
  loadMergeCapabilities: (
    cwd: string,
    repository: string,
  ) => Effect.Effect<PullRequestDetail["mergeCapabilities"], unknown>;
  withGitHubRead: GitHubCliShape["withRead"];
  cacheDetail: (
    input: {
      projectId: ProjectId | null;
      repository: string;
      number: number;
      forceRefresh: boolean;
    },
    load: Effect.Effect<PullRequestDetail, unknown>,
  ) => Effect.Effect<PullRequestDetail, unknown>;
  finalizeMutationCaches: (
    repository: string,
    number: number,
    options: { readonly wholeRepository: boolean },
  ) => Effect.Effect<void, never>;
}): PullRequestOperations {
  const fallbackCwd = dependencies.fallbackCwd ?? os.homedir();

  const resolveReadTarget = (input: {
    projectId?: ProjectId | null | undefined;
    repository: string;
  }) =>
    Effect.gen(function* () {
      if (input.projectId != null) {
        const project = yield* dependencies.findProject(input.projectId);
        const repository = yield* dependencies.validateProjectRepository(project, input.repository);
        return { project, repository, cwd: project.workspaceRoot };
      }
      const resolved = dependencies.findProjectByRepository
        ? yield* dependencies.findProjectByRepository(input.repository)
        : {
            project: null,
            repository: yield* dependencies.validateRepository(input.repository),
          };
      return {
        project: resolved.project,
        repository: resolved.repository,
        cwd: resolved.project?.workspaceRoot ?? fallbackCwd,
      };
    });

  const loadDetail = (
    target: {
      readonly project: OrchestrationProject | null;
      readonly repository: string;
      readonly cwd: string;
    },
    number: number,
  ) =>
    Effect.gen(function* () {
      const { project, repository, cwd } = target;
      const [owner = "", repo = ""] = repository.split("/");
      const mergeCapabilitiesEffect = project
        ? dependencies.loadMergeCapabilities(cwd, repository)
        : dependencies
            .loadMergeCapabilities(cwd, repository)
            .pipe(Effect.catch(() => Effect.succeed(READ_ONLY_MERGE_CAPABILITIES)));
      const [detail, mergeCapabilities, reviewCommentsResult, stackResult] = yield* Effect.all(
        [
          dependencies.withGitHubRead(
            dependencies.github.getPullRequestDetail({
              cwd,
              repository,
              number,
            }),
          ),
          mergeCapabilitiesEffect,
          dependencies
            .withGitHubRead(
              dependencies.github.getPullRequestReviewComments({
                cwd,
                host: "github.com",
                owner,
                repo,
                number,
              }),
            )
            .pipe(
              Effect.map((result) => ({ ...result, incomplete: false })),
              Effect.catch(() =>
                Effect.succeed({ comments: [], truncated: false, incomplete: true }),
              ),
            ),
          dependencies
            .withGitHubRead(
              dependencies.github.getPullRequestStack({
                cwd,
                repository,
                number,
              }),
            )
            .pipe(
              Effect.map((stack) => ({ stack, incomplete: false as const })),
              Effect.catch(() => Effect.succeed({ stack: null, incomplete: true as const })),
            ),
        ],
        { concurrency: 4 },
      );
      const comments = [
        ...detail.comments,
        ...reviewCommentsResult.comments.map((comment) => ({
          id: comment.id,
          kind: "review-comment" as const,
          author: comment.author
            ? {
                login: comment.author,
                name: null,
                avatarUrl: githubAvatarUrlForLogin(comment.author),
                url: null,
              }
            : null,
          body: comment.body,
          createdAt: comment.createdAt ?? detail.updatedAt,
          updatedAt: null,
          url: comment.url,
          path: comment.path,
          reviewState: null,
        })),
      ].toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
      return {
        projectId: project?.id ?? null,
        projectTitle: project?.title ?? null,
        workspaceRoot: project?.workspaceRoot ?? null,
        repository,
        ...detail,
        comments,
        commentsTruncated: reviewCommentsResult.truncated,
        commentsIncomplete: reviewCommentsResult.incomplete,
        mergeCapabilities,
        stack: stackResult.stack,
        stackMetadataIncomplete: stackResult.incomplete,
      } satisfies PullRequestDetail;
    });

  const detail: PullRequestServiceShape["detail"] = (input) =>
    Effect.gen(function* () {
      // Validate before touching the cache so a crafted repository never reads a cached entry.
      const target = yield* resolveReadTarget(input);
      return yield* dependencies.cacheDetail(
        {
          projectId: target.project?.id ?? null,
          repository: target.repository,
          number: input.number,
          forceRefresh: input.forceRefresh === true,
        },
        loadDetail(target, input.number),
      );
    });

  const diff: PullRequestServiceShape["diff"] = (input) =>
    Effect.gen(function* () {
      const target = yield* resolveReadTarget(input);
      return yield* dependencies.withGitHubRead(
        dependencies.github.getPullRequestDiff({
          cwd: target.cwd,
          repository: target.repository,
          number: input.number,
        }),
      );
    });

  const action: PullRequestServiceShape["action"] = (input) =>
    Effect.gen(function* () {
      const project = yield* dependencies.findProject(input.projectId);
      const repository = yield* dependencies.validateProjectRepository(project, input.repository);
      if (input.action === "merge") {
        const mergeMethod = input.mergeMethod ?? "merge";
        const capabilities = yield* dependencies.github.getRepositoryMergeCapabilities({
          cwd: project.workspaceRoot,
          repository,
        });
        if (!isPullRequestMergeMethodAllowed(capabilities, mergeMethod)) {
          return yield* Effect.fail(
            new Error(`The repository does not allow the ${mergeMethod} merge method.`),
          );
        }
        yield* dependencies.github.getPullRequestStack({
          cwd: project.workspaceRoot,
          repository,
          number: input.number,
        });
      }
      const result = yield* dependencies.github
        .runPullRequestAction({
          cwd: project.workspaceRoot,
          repository,
          number: input.number,
          action: input.action,
          ...(input.expectedHeadSha ? { expectedHeadSha: input.expectedHeadSha } : {}),
          ...(input.mergeMethod ? { mergeMethod: input.mergeMethod } : {}),
        })
        .pipe(
          Effect.ensuring(
            dependencies.finalizeMutationCaches(repository, input.number, {
              wholeRepository: input.action === "merge",
            }),
          ),
        );
      return {
        projectId: project.id,
        repository,
        number: input.number,
        workspaceRoot: project.workspaceRoot,
        mergeOutcome: result.mergeOutcome,
      };
    });

  const comment: PullRequestServiceShape["comment"] = (input) =>
    Effect.gen(function* () {
      const project = yield* dependencies.findProject(input.projectId);
      const repository = yield* dependencies.validateProjectRepository(project, input.repository);
      yield* dependencies.github
        .commentOnPullRequest({
          cwd: project.workspaceRoot,
          repository,
          number: input.number,
          body: input.body,
        })
        .pipe(
          Effect.ensuring(
            dependencies.finalizeMutationCaches(repository, input.number, {
              wholeRepository: false,
            }),
          ),
        );
      return {
        projectId: project.id,
        repository,
        number: input.number,
        workspaceRoot: project.workspaceRoot,
        mergeOutcome: null,
      };
    });

  const editTitle: PullRequestServiceShape["editTitle"] = (input) =>
    Effect.gen(function* () {
      const project = yield* dependencies.findProject(input.projectId);
      const repository = yield* dependencies.validateProjectRepository(project, input.repository);
      yield* dependencies.github
        .editPullRequestTitle({
          cwd: project.workspaceRoot,
          repository,
          number: input.number,
          title: input.title,
        })
        .pipe(
          Effect.ensuring(
            dependencies.finalizeMutationCaches(repository, input.number, {
              wholeRepository: false,
            }),
          ),
        );
      return {
        projectId: project.id,
        repository,
        number: input.number,
        workspaceRoot: project.workspaceRoot,
        mergeOutcome: null,
      };
    });

  const setPinned: PullRequestServiceShape["setPinned"] = (input) =>
    Effect.gen(function* () {
      const project = yield* dependencies.findProject(input.projectId);
      const repository = yield* input.isPinned
        ? dependencies.validateProjectRepository(project, input.repository)
        : dependencies.validateRepository(input.repository);
      yield* dependencies.pins.setPinned({
        projectId: project.id,
        repositoryKey: repository.toLowerCase(),
        number: input.number,
        isPinned: input.isPinned,
      });
      return {
        projectId: project.id,
        repository,
        number: input.number,
        isPinned: input.isPinned,
      };
    });

  const updateBranch: PullRequestServiceShape["updateBranch"] = (input) =>
    Effect.gen(function* () {
      if (input.projectId == null) {
        return yield* Effect.fail(new Error("Project not found."));
      }
      const project = yield* dependencies.findProject(input.projectId);
      const repository = yield* dependencies.validateProjectRepository(project, input.repository);
      yield* dependencies.github
        .updatePullRequestBranch({
          cwd: project.workspaceRoot,
          repository,
          number: input.number,
        })
        .pipe(
          Effect.ensuring(
            dependencies.finalizeMutationCaches(repository, input.number, {
              wholeRepository: false,
            }),
          ),
        );
    });

  return { detail, diff, action, comment, editTitle, setPinned, updateBranch };
}
