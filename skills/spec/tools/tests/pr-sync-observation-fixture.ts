import type { PrTarget } from "../runtime/codex/pr-sync-observation";

export function page<T>(nodes: T[]) {
  return { totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes };
}

export function prTarget(head = "a".repeat(40), main = "b".repeat(40)): PrTarget {
  const origin = "https://github.com/fixture/example.git";
  return { origin, originKey: Bun.CryptoHasher.hash("sha256", origin, "hex"), head, main,
    number: 875, branch: "feat/alpha", base: "main" };
}

export function statusResponse(target = prTarget()) {
  const { branch, head, main, number: prNumber } = target;
  const repo = { id: "repo-1", nameWithOwner: "fixture/example", url: "https://github.com/fixture/example", viewerPermission: "WRITE" };
  const mainRef = { name: "main", target: { oid: main } };
  const checks = [{ __typename: "CheckRun", name: "Unit tests", status: "IN_PROGRESS", conclusion: null,
    startedAt: "2026-12-01T10:00:00Z", completedAt: null, detailsUrl: null }];
  const commit = { oid: head, statusCheckRollup: { contexts: page(checks) } };
  const pr = {
    id: "pr-1", number: prNumber, url: repo.url + "/pull/" + prNumber, state: "OPEN", isDraft: false, isCrossRepository: false,
    mergeable: "MERGEABLE", mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED",
    headRefName: branch, headRefOid: head, headRepository: { id: repo.id }, headRef: { target: { oid: head } },
    baseRefName: "main", baseRefOid: main, baseRepository: { id: repo.id }, baseRef: { target: { oid: main } },
    labels: page([{ name: "hold-for-review" }]), latestOpinionatedReviews: page([]), commits: { nodes: [{ commit }] },
  };
  return { data: { viewer: { login: "fixture-user" }, repository: { ...repo, defaultBranchRef: mainRef, pullRequest: pr } } };
}
