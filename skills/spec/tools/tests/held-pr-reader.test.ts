import { expect, test } from "bun:test";
import { githubHeldPrReader, githubHeldStatusReader } from "../launch/held-pr-reader";
import type { HeldPrQuery } from "../launch/interactive-hold";
import { runHeldController } from "../runtime/codex/held-controller";
import { specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { heldResponse, origin, page, ref, thread } from "./held-pr-fixture";
import { asyncStubRunner } from "./stub-runner";

function fixture() {
  const prerequisite = specFixture("pricing", { phases: [phaseState({ done: true, deployed: true })] });
  const spec = specFixture("alpha", { phases: [phaseState({
    edges: phaseEdges({ declared: true, pr: "A", needsDeployed: ["pricing#1"] }),
  })] });
  const checkout = structuredClone(spec.state);
  checkout.phases[0]!.done = true;
  const query: HeldPrQuery = {
    origin, spec: "alpha", group: "A", branch: "feat/alpha-pr-a", number: 875, head: "b".repeat(40),
    base: { branch: "main", head: "a".repeat(40) }, published: spec.state, checkout,
    nodes: new Map([["alpha", spec.node], ["pricing", prerequisite.node]]), duplicates: [],
  };
  return { query, prerequisite };
}

function read(body: unknown, input = fixture().query, signal = new AbortController().signal) {
  const runner = asyncStubRunner([[["gh", "api"], { stdout: JSON.stringify(body) }]]);
  return { runner, response: githubHeldPrReader("/fixture", runner).read(input, signal) };
}

test("status can report a held review or a stale vote without relaxing the launch gate", async () => {
  for (const state of ["REVIEW_REQUIRED", "CHANGES_REQUESTED", "OLD_APPROVAL", "HELD"] as const) {
    const body = heldResponse({ review: state === "REVIEW_REQUIRED" ? "none" : "approved",
      reviewedHead: state === "OLD_APPROVAL" ? "f".repeat(40) : undefined, labels: state === "HELD" ? ["hold-for-review"] : [] });
    const pr = body.data.repository.pullRequest;
    if (state === "REVIEW_REQUIRED" || state === "CHANGES_REQUESTED") pr.reviewDecision = state;
    if (state === "CHANGES_REQUESTED") pr.latestOpinionatedReviews.nodes[0]!.state = state;
    const { response, runner } = read(body);
    expect((await response).ok).toBeFalse();
    const status = await githubHeldStatusReader("/fixture", runner).read(fixture().query, new AbortController().signal);
    const review = ({ REVIEW_REQUIRED: "review-required", CHANGES_REQUESTED: "changes-requested",
      OLD_APPROVAL: "unknown", HELD: "approved" } as const)[state];
    if (!status.ok) throw Error(status.reason);
    expect(status.value.review).toBe(review);
    expect(status.value.reviewedHead).toBe(state === "CHANGES_REQUESTED" || state === "HELD" ? pr.headRefOid : undefined);
    expect(runner.calls[0]).toEqual(runner.calls[1]);
  }
});

test("approved review status counts unresolved discussions even on outdated lines, without returning thread data", async () => {
  const body = heldResponse({ review: "approved", labels: ["hold-for-review"] });
  body.data.repository.pullRequest.reviewThreads = page([
    thread("open-line", false), thread("resolved-line", true), thread("open-prior-line", false, true),
  ]);
  const { runner, response } = read(body);
  expect((await response).ok).toBeFalse();
  const result = await githubHeldStatusReader("/fixture", runner).read(fixture().query, new AbortController().signal);
  expect(result).toMatchObject({ ok: true, value: {
    review: "approved", reviewThreads: { total: 3, unresolved: 2, outdatedUnresolved: 1 },
  } });
  expect(JSON.stringify(result)).not.toContain("open-prior-line");
  const query = runner.calls.at(-1)?.argv[6];
  expect(query).toContain("reviewThreads(first: 100)");
  expect(query).not.toMatch(/body|comments|mutation/i);
});

test("missing, partial, duplicate and malformed review threads cannot imply that all comments are resolved", async () => {
  const open = thread("original", false);
  for (const row of [
    undefined, null, { ...page([open]), pageInfo: { hasNextPage: true } }, { ...page([open]), totalCount: 2 },
    page([open, open]), page([null]), page([{ ...open, id: "" }]), page([{ ...open, isResolved: "false" }]),
    page([{ ...open, isOutdated: undefined }]), page(Array.from({ length: 101 }, (_, index) => thread("id-" + index, true))),
  ]) {
    const body = heldResponse({ review: "approved" });
    Object.assign(body.data.repository.pullRequest, { reviewThreads: row });
    const runner = asyncStubRunner([[["gh", "api"], { stdout: JSON.stringify(body) }]]);
    const result = await githubHeldStatusReader("/fixture", runner).read(fixture().query, new AbortController().signal);
    expect(result.ok).toBeFalse();
  }
});

test("a single read-only query pins both refs and the review commit for a qualified GitHub repository", async () => {
  for (const url of [origin, "git@github.com:acme/app.git", "ssh://git@github.com/acme/app", "https://github.com/acme/app"]) {
    const query = { ...fixture().query, origin: url };
    const { runner, response } = read(heldResponse({ review: "approved", labels: ["CI"] }), query);
    expect(await response).toMatchObject({ ok: true, value: {
      origin: url, number: 875, state: "OPEN", review: "approved", reviewedHead: query.head,
      deployment: "clear", headRefOid: query.head, baseRefOid: query.base.head, labels: ["CI"],
      checks: [{ name: "unit", bucket: "pass" }],
    } });
    expect(runner.calls).toHaveLength(1);
    const call = runner.calls[0]!;
    expect(call.cwd).toBe("/fixture");
    expect(call.argv.slice(0, 6)).toEqual(["gh", "api", "--hostname", "github.com", "graphql", "-f"]);
    expect(call.argv[6]).toStartWith("query=query HeldPullRequest(");
    expect(call.argv[6]).not.toContain("mutation");
    expect(call.argv.slice(7)).toEqual(["-f", "owner=acme", "-f", "name=app", "-F", "number=875"]);
  }
});

test("a known lack of review is different from missing votes or deployment evidence", async () => {
  expect(await read(heldResponse()).response).toMatchObject({ ok: true, value: { review: "none", deployment: "clear" } });
  for (const change of ["missing", "not-deployed", "unknown", "ambiguous", "unfinished", "removed", "regrouped", "unticked"]) {
    const { query, prerequisite } = fixture();
    if (change === "missing") query.nodes = new Map();
    if (change === "ambiguous") query.duplicates = ["pricing"];
    if (change === "not-deployed") prerequisite.node.phases[0]!.deployed = false;
    if (change === "unfinished") prerequisite.node.phases[0]!.done = false;
    if (change === "unknown") prerequisite.node.phases = [];
    if (change === "removed") query.checkout.phases[0]!.edges.needsDeployed = [];
    if (change === "regrouped") query.checkout.phases[0]!.edges.pr = "B";
    if (change === "unticked") query.checkout.phases[0]!.done = false;
    const { runner, response } = read(heldResponse(), query);
    expect((await response).ok, change).toBeFalse();
    expect(runner.calls).toBeEmpty();
  }
});

test("a collapsed duplicate check cannot produce a green held status", async () => {
  const body = heldResponse();
  const rows = body.data.repository.pullRequest.commits.nodes[0]!.commit.statusCheckRollup;
  const item = rows.contexts.nodes[0]!;
  rows.contexts = page([{ ...item, conclusion: "FAILURE" }, item]);
  const runner = asyncStubRunner([[["gh", "api"], { stdout: JSON.stringify(body) }]]);
  const reader = githubHeldStatusReader("/fixture", runner);
  expect((await reader.read(fixture().query, new AbortController().signal)).ok).toBeFalse();
});

test("a redirected, stale, incomplete or cross-repository PR never grants a held launch", async () => {
  const body = heldResponse({ review: "approved" });
  const repo = body.data.repository;
  const pr = repo.pullRequest;
  const previous = "c".repeat(40);
  const incomplete = { ...page([]), pageInfo: { hasNextPage: true } };
  for (const change of [
    { number: 874 }, { url: "https://github.com/other/app/pull/875" }, { isDraft: true }, { state: "MERGED" },
    { isCrossRepository: true }, { headRepository: { id: "fork" } }, { baseRepository: null },
    { baseRefName: "other" }, { baseRefOid: previous }, { baseRef: ref(previous) }, { headRefName: "other" },
    { headRefOid: previous }, { headRef: ref(previous) }, { mergeable: "UNKNOWN" }, { mergeStateStatus: null },
    { commits: { nodes: [] } }, { commits: { nodes: [{ commit: { oid: previous, statusCheckRollup: null } }] } },
    { commits: { nodes: [{ commit: { oid: pr.headRefOid, statusCheckRollup: null } }] } },
    { commits: { nodes: [{ commit: { oid: pr.headRefOid, statusCheckRollup: { contexts: incomplete } } }] } },
    { labels: page([{ name: "Hold-For-Review" }]) }, { labels: incomplete }, { labels: undefined },
    { reviewDecision: "CHANGES_REQUESTED" }, { reviewDecision: "REVIEW_REQUIRED" }, { reviewDecision: null },
    { latestOpinionatedReviews: incomplete }, { latestOpinionatedReviews: page([]) }, { latestOpinionatedReviews: null },
    { latestOpinionatedReviews: page([{ author: { login: "A" }, state: "APPROVED", commit: { oid: previous } }]) },
    { latestOpinionatedReviews: page([{ ...pr.latestOpinionatedReviews.nodes[0], state: "CHANGES_REQUESTED" }]) },
  ]) {
    const data = { repository: { ...repo, pullRequest: { ...pr, ...change } } };
    expect((await read({ data }).response).ok, JSON.stringify(change)).toBeFalse();
  }
  for (const change of [{ nameWithOwner: "other/app" }, { id: "fork" }, { url: "https://github.com/other/app" },
    { defaultBranchRef: { name: "main", ...ref(previous) } }]) {
    expect((await read({ data: { repository: { ...repo, ...change } } }).response).ok).toBeFalse();
  }
  expect((await read({ ...body, errors: [{ message: "partial" }] }).response).ok).toBeFalse();
});

test("known failures and pending checks may be watched while missing or unrecognized conclusions stop", async () => {
  for (const conclusion of ["FAILURE", "PENDING", "NOT_KNOWN", ""]) {
    const row = heldResponse();
    const checks = row.data.repository.pullRequest.commits.nodes[0]!.commit.statusCheckRollup.contexts;
    Object.assign(checks.nodes[0]!, conclusion === "PENDING" ? { status: "IN_PROGRESS", conclusion: null } : { conclusion });
    const actual = await read(row).response;
    if (conclusion === "FAILURE" || conclusion === "PENDING") {
      expect(actual).toMatchObject({ ok: true, value: { checks: [{ bucket: conclusion === "FAILURE" ? "fail" : "running" }] } });
    } else expect(actual.ok).toBeFalse();
  }
});

test("bad origins, unqualified input and other launch actions are refused before tool access", async () => {
  for (const url of ["/fixture/origin.git", "git://github.com/acme/app", "https://token@github.com/acme/app",
    "git@github.com.fake:acme/app.git", origin + "?repo=other", origin + "/more", origin + "\n", "https://github.com/acme/.."]) {
    const { runner, response } = read(heldResponse(), { ...fixture().query, origin: url });
    expect((await response).ok).toBeFalse();
    expect(runner.calls).toBeEmpty();
  }
  for (const change of [{ number: 0 }, { number: 1.2 }, { head: "abc" }, { group: "B" }, { branch: "main" }]) {
    const { runner, response } = read(heldResponse(), { ...fixture().query, ...change });
    expect((await response).ok).toBeFalse();
    expect(runner.calls).toBeEmpty();
  }
  for (const args of [["receive"], ["launch", "execute", "alpha", "1"], ["launch", "babysit", "alpha", "A", "auto"]])
    expect((await runHeldController(args)).ok).toBeFalse();
});

test("cancellation, concurrent changes and command failures cannot use otherwise valid output", async () => {
  const stdout = JSON.stringify(heldResponse());
  for (const event of ["abort", "move", "failed", "partial", "malformed"]) {
    const controller = new AbortController();
    const { query } = fixture();
    const reader = githubHeldPrReader("/fixture", { async run() {
      if (event === "abort") controller.abort();
      if (event === "move") query.number++;
      return { code: event === "failed" ? 1 : 0, stderr: event === "partial" ? "incomplete" : "",
        stdout: event === "malformed" ? "{" : stdout };
    } });
    expect((await reader.read(query, controller.signal)).ok, event).toBeFalse();
  }
});

test("the launch observation carries the exact check commit through normalization", async () => {
  const { query } = fixture();
  expect(await read(heldResponse(), query).response).toMatchObject({ ok: true, value: { checksHead: query.head } });
});
