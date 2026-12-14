import { expect, test } from "bun:test";
import { parsePrObservation } from "../runtime/codex/pr-sync-observation";
import { parsePrSyncRequest, runPrSyncRequest } from "../runtime/codex/pr-sync-request";
import { page, prTarget, statusResponse } from "./pr-sync-observation-fixture";

const target = prTarget();
const data = statusResponse().data;
const original = data.repository.pullRequest;
const parse = (pr: object, repo = {}) => parsePrObservation({
  data: { ...data, repository: { ...data.repository, ...repo, pullRequest: { ...original, ...pr } } },
}, target);

test("native PR sync has no reader, target SHA, approval or branch override", async () => {
  expect(parsePrSyncRequest(["pr", "sync", "alpha"])).toEqual({ spec: "alpha", group: "default" });
  expect(parsePrSyncRequest(["pr", "sync", "alpha", "A"])).toEqual({ spec: "alpha", group: "A" });
  for (const args of [[], ["pr", "sync", "../alpha"], ["pr", "sync", "alpha", "--reader", "gh"],
    ["pr", "sync", "alpha", "--sha", target.head], ["reply", "pr-sync", "yes"], ["pr", "sync", "alpha", "feat/alpha"]]) {
    expect(parsePrSyncRequest(args)).toBeUndefined();
    expect((await runPrSyncRequest(args)).ok).toBeFalse();
  }
});

test("pending GitHub status needs no vote, but an approval must name the reviewed head", () => {
  expect(parse({})).toMatchObject({ ok: true, value: { review: "Review required", view: { checks: [{ bucket: "running" }] } } });
  expect(parse({ reviewDecision: null })).toMatchObject({ ok: true, value: { review: "No approval verified" } });
  const vote = { state: "APPROVED", author: { login: "reviewer" }, commit: { oid: target.head } };
  const approved = { reviewDecision: "APPROVED", latestOpinionatedReviews: page([vote]) };
  expect(parse(approved)).toMatchObject({ ok: true, value: { review: "Approved on " + target.head } });
  for (const rows of [[], [vote, vote], [{ ...vote, commit: null }], [{ ...vote, commit: { oid: target.main } }],
    [{ ...vote, state: "CHANGES_REQUESTED" }]]) {
    expect(parse({ ...approved, latestOpinionatedReviews: page<object>(rows) }).ok).toBeFalse();
  }
});

test("fork, redirect, missing permission, mismatched SHA and incomplete rollups are unavailable", () => {
  for (const repo of [{ id: "other" }, { nameWithOwner: "elsewhere/example" }, { viewerPermission: "READ" },
    { viewerPermission: null }, { defaultBranchRef: null }]) expect(parse({}, repo).ok).toBeFalse();
  for (const pr of [{ state: "MERGED" }, { headRef: null }, { baseRefOid: target.head }, { headRefOid: "" },
    { headRepository: null }, { baseRepository: { id: "fork" } }, { headRefName: "wrong" }, { number: 3 },
    { isCrossRepository: true }, { url: "https://example.invalid/pull/875" },
    { commits: { nodes: [] } }, { labels: { ...original.labels, pageInfo: { hasNextPage: true } } }]) {
    expect(parse(pr).ok).toBeFalse();
  }
  const statuses = original.commits.nodes[0]!.commit.statusCheckRollup.contexts;
  for (const contexts of [{ ...statuses, totalCount: 55 }, { ...statuses, pageInfo: { hasNextPage: true } },
    page([{ __typename: "unknown" }]), page([...statuses.nodes, ...statuses.nodes])]) {
    expect(parse({ commits: { nodes: [{ commit: { oid: target.head, statusCheckRollup: { contexts } } }] } }).ok).toBeFalse();
  }
  expect(parsePrObservation({ data, errors: [] }, target).ok).toBeFalse();
  for (const origin of ["git@github.com:other/example.git", "https://github.com.evil/fixture/example", "file:///repo",
    "https://user:token@github.com/fixture/example", "https://github.com/fixture/example?ref=main"]) {
    expect(parsePrObservation({ data }, { ...target, origin, originKey: Bun.CryptoHasher.hash("sha256", origin, "hex") }).ok).toBeFalse();
  }
});
