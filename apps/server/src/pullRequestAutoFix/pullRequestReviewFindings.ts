import { normalizeGitHubPullRequestUrl } from "@synara/shared/githubRepository";
import { Effect, Schema } from "effect";

import { GitHubCliError } from "../git/Errors.ts";
import type { GitHubCliShape } from "../git/Services/GitHubCli.ts";

const REVIEW_THREAD_PAGE_SIZE = 100;
const REVIEW_THREAD_PAGE_LIMIT = 5;

const REVIEW_FINDINGS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      headRefOid
      reviewDecision
      latestOpinionatedReviews(first: 50) {
        nodes {
          id
          url
          state
          body
          authorAssociation
          viewerDidAuthor
          author { __typename }
          commit { oid }
        }
      }
      reviewThreads(first: $first, after: $after) {
        nodes {
          isResolved
          isOutdated
          comments(first: 1) {
            nodes {
              id
              url
              authorAssociation
              viewerDidAuthor
              author { __typename }
              commit { oid }
            }
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const AuthoredFields = {
  id: Schema.NonEmptyString,
  url: Schema.String,
  authorAssociation: Schema.String,
  viewerDidAuthor: Schema.Boolean,
  author: Schema.NullOr(Schema.Struct({ __typename: Schema.String })),
  commit: Schema.NullOr(Schema.Struct({ oid: Schema.String })),
} as const;
const ReviewComment = Schema.Struct(AuthoredFields);
const Review = Schema.Struct({ ...AuthoredFields, state: Schema.String, body: Schema.String });

const nodes = <S extends Schema.Top>(node: S) =>
  Schema.Struct({ nodes: Schema.Array(Schema.NullOr(node)) });

const ReviewFindingsResponse = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.Struct({
      repository: Schema.Struct({
        pullRequest: Schema.Struct({
          headRefOid: Schema.NonEmptyString,
          reviewDecision: Schema.NullOr(Schema.String),
          latestOpinionatedReviews: Schema.NullOr(nodes(Review)),
          reviewThreads: Schema.Struct({
            nodes: Schema.Array(
              Schema.NullOr(
                Schema.Struct({
                  isResolved: Schema.Boolean,
                  isOutdated: Schema.Boolean,
                  comments: nodes(ReviewComment),
                }),
              ),
            ),
            pageInfo: Schema.Struct({
              hasNextPage: Schema.Boolean,
              endCursor: Schema.NullOr(Schema.String),
            }),
          }),
        }),
      }),
    }),
  }),
);
type PullRequestNode = (typeof ReviewFindingsResponse.Type)["data"]["repository"]["pullRequest"];

export interface PullRequestReviewFinding {
  readonly id: string;
  readonly url: string;
  readonly fromAnotherPerson: boolean;
}

export interface PullRequestReviewObservation {
  readonly headSha: string;
  readonly changesRequested: boolean;
  readonly findings: ReadonlyArray<PullRequestReviewFinding>;
}

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

function toFinding(
  authored: typeof ReviewComment.Type,
  pullRequestUrl: string,
  headSha: string,
): PullRequestReviewFinding[] {
  const isApp = authored.author?.__typename === "Bot";
  const hasRepositoryAccess =
    authored.viewerDidAuthor || TRUSTED_ASSOCIATIONS.has(authored.authorAssociation);
  const mayStartTurn = isApp || hasRepositoryAccess;
  const stillAppliesToHead = authored.commit?.oid === headSha;
  if (!mayStartTurn || !stillAppliesToHead) return [];
  const anchor = /#(discussion_r|pullrequestreview-)\d+$/.exec(authored.url)?.[0];
  if (!anchor || normalizeGitHubPullRequestUrl(authored.url) !== pullRequestUrl) return [];
  return [
    {
      id: authored.id,
      url: `${pullRequestUrl}${anchor}`,
      fromAnotherPerson: !isApp && !authored.viewerDidAuthor,
    },
  ];
}

function pageFindings(node: PullRequestNode, pullRequestUrl: string): PullRequestReviewFinding[] {
  return node.reviewThreads.nodes.flatMap((thread) => {
    const root = thread?.comments.nodes[0];
    if (!thread || thread.isResolved || thread.isOutdated || !root) return [];
    return toFinding(root, pullRequestUrl, node.headRefOid);
  });
}

export const readPullRequestReviewFindings = Effect.fnUntraced(function* (
  gitHubCli: Pick<GitHubCliShape, "execute">,
  input: { readonly cwd: string; readonly pullRequestUrl: string },
) {
  const invalid = (detail: string, cause?: unknown) =>
    new GitHubCliError({
      operation: "readPullRequestReviewFindings",
      detail,
      ...(cause === undefined ? {} : { cause }),
    });
  const target = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(
    input.pullRequestUrl,
  );
  if (!target) return yield* invalid("The pull request URL is invalid.");
  const [, owner, repo, number] = target;

  const findings: PullRequestReviewFinding[] = [];
  let headSha: string | null = null;
  let changesRequested = false;
  let after: string | null = null;
  for (let page = 0; page < REVIEW_THREAD_PAGE_LIMIT; page++) {
    const result: { readonly stdout: string } = yield* gitHubCli.execute({
      cwd: input.cwd,
      args: [
        "api",
        "graphql",
        "--hostname",
        "github.com",
        "-f",
        `query=${REVIEW_FINDINGS_QUERY}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `repo=${repo}`,
        "-F",
        `number=${number}`,
        "-F",
        `first=${REVIEW_THREAD_PAGE_SIZE}`,
        ...(after === null ? [] : ["-f", `after=${after}`]),
      ],
    });
    const node: PullRequestNode = yield* Schema.decodeUnknownEffect(ReviewFindingsResponse)(
      result.stdout,
    ).pipe(
      Effect.map((response) => response.data.repository.pullRequest),
      Effect.mapError((cause) => invalid("GitHub returned invalid review data.", cause)),
    );
    if (headSha === null) {
      headSha = node.headRefOid;
      changesRequested = node.reviewDecision === "CHANGES_REQUESTED";
      for (const review of node.latestOpinionatedReviews?.nodes ?? []) {
        if (review?.state !== "CHANGES_REQUESTED" || review.body.trim() === "") continue;
        findings.push(...toFinding(review, input.pullRequestUrl, node.headRefOid));
      }
    } else if (headSha !== node.headRefOid) {
      return yield* invalid("The pull request head changed while its reviews were loading.");
    }
    findings.push(...pageFindings(node, input.pullRequestUrl));
    const { hasNextPage, endCursor } = node.reviewThreads.pageInfo;
    if (!hasNextPage || endCursor === null) break;
    after = endCursor;
  }
  return { headSha: headSha!, changesRequested, findings } satisfies PullRequestReviewObservation;
});
