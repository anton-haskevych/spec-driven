import type { InteractivePrEvidence } from "../launch/interactive-pr";
import { prView } from "./pr-factories";

export const origin = "https://github.com/acme/app.git";
const repository = { id: "repo-acme", nameWithOwner: "acme/app", url: "https://github.com/acme/app" };
export const page = <T>(nodes: T[]) => ({ totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes });
export const ref = (oid: string) => ({ target: { oid } });
export const thread = (id: string, isResolved: boolean, isOutdated = false) => ({ id, isResolved, isOutdated });

export function heldResponse(overrides: Partial<InteractivePrEvidence["pr"]> = {}) {
  const view = prView({ headRefName: "feat/alpha-pr-a", headRefOid: "b".repeat(40), ...overrides });
  const base = overrides.baseRefOid ?? "a".repeat(40);
  const head = view.headRefOid;
  const review = overrides.review === "approved";
  const votes = review ? [{ state: "APPROVED", author: { login: "reviewer" }, commit: { oid: overrides.reviewedHead ?? head } }] : [];
  const pullRequest = {
    number: view.number, state: view.state, isDraft: view.isDraft, url: view.url,
    mergeable: view.mergeable, mergeStateStatus: view.mergeStateStatus,
    baseRefOid: base, baseRefName: view.baseRefName, baseRef: ref(base), baseRepository: { id: repository.id },
    headRefOid: head, headRefName: view.headRefName, headRef: ref(head), headRepository: { id: repository.id },
    isCrossRepository: overrides.crossRepository ?? false, labels: page((overrides.labels ?? []).map(name => ({ name }))),
    reviewDecision: review ? "APPROVED" : null, latestOpinionatedReviews: page(votes),
    reviewThreads: page<ReturnType<typeof thread>>([]),
    commits: { nodes: [{ commit: { oid: head, statusCheckRollup: { contexts: page([
      { __typename: "CheckRun", name: "unit", status: "COMPLETED", conclusion: "SUCCESS",
        startedAt: "2026-12-12T00:00:00Z", completedAt: "2026-12-12T00:02:00Z", detailsUrl: "" },
    ]) } } }] },
  };
  return { data: { repository: { ...repository, defaultBranchRef: { name: view.baseRefName, ...ref(base) }, pullRequest } } };
}
