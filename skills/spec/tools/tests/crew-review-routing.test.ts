import { afterEach, beforeEach, expect, test } from "bun:test";
import { managedCheck } from "./support/crew/managed-tick";
import { managedWait } from "./support/crew/managed-wait";
import { managedWorldReader } from "./support/crew/managed-world";
import { githubHeldStatusReader } from "../launch/held-pr-reader";
import { toPrRows, type PrReview } from "../pr/checks/rollup";
import { crewFixture } from "./crew-entry-fixture";
import { unwrap } from "./crew-tick-fixture";
import { fakeClock } from "./fake-clock";
import { heldResponse, origin, page, thread } from "./held-pr-fixture";
import { asyncStubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-review-"); });
afterEach(() => tree.cleanup());

async function fixture(host: string, vote: PrReview | "none", options: {
  stale?: boolean; blocked?: boolean; unresolved?: boolean; label?: boolean;
} = {}) {
  const f = crewFixture(tree, { sitter: true });
  const { sample, choice, input, deps } = f;
  const checkout = sample.checkouts[0]!;
  choice.host = host;
  choice.assignment.base = { ...choice.assignment.base, url: origin };
  checkout.assignment.base.url = origin;
  f.controller.originUrl = origin;
  const { head, branch, base, path } = choice.assignment;
  const number = choice.number!;
  const body = heldResponse({
    number, url: "https://github.com/acme/app/pull/" + number,
    headRefName: branch, headRefOid: head, baseRefOid: base.head,
    review: vote === "changes-requested" ? "approved" : vote,
    reviewedHead: options.stale ? base.head : head,
    labels: options.label ? ["Hold-For-Review"] : [],
    mergeStateStatus: options.blocked ? "BLOCKED" : "CLEAN",
  });
  const pr = body.data.repository.pullRequest;
  if (vote === "review-required") pr.reviewDecision = "REVIEW_REQUIRED";
  if (vote === "changes-requested") {
    pr.reviewDecision = "CHANGES_REQUESTED";
    pr.latestOpinionatedReviews.nodes[0]!.state = pr.reviewDecision;
  }
  if (options.unresolved) pr.reviewThreads = page([thread("old", false, true)]);
  const runner = asyncStubRunner([[["gh", "api"], { stdout: JSON.stringify(body) }]]);
  const { inputs } = sample;
  const published = inputs.states.get("alpha")!;
  checkout.pr = unwrap(await githubHeldStatusReader(path, runner).read({
    origin, spec: "alpha", group: "A", number, branch, head, base, published, checkout: published,
    nodes: inputs.nodes, duplicates: [],
  }, new AbortController().signal));
  const statusCheckRollup = pr.commits.nodes[0]!.commit.statusCheckRollup.contexts.nodes;
  inputs.prs = { ok: true, value: toPrRows([{ ...pr, labels: pr.labels.nodes, statusCheckRollup }], [], []) };
  const ports = { read: managedWorldReader([choice], deps.read) };
  const check = async () => unwrap(await managedCheck(input, ports));
  const wait = async () => unwrap(await managedWait(input, ports, { clock: fakeClock(), intervalMs: 10, timeoutMs: 20 }));
  const untouched = async () => expect([...f.calls, ...f.launched, ...await f.stored()]).toEqual([]);
  return { ...f, check, wait, untouched };
}

for (const host of ["claude", "codex"]) {
  for (const reason of ["blocked", "unresolved"] as const) {
    test(host + " cannot offer auto on an approved head with " + reason + " review evidence", async () => {
      const f = await fixture(host, "approved", { [reason]: true });
      expect(await f.check()).toMatchObject({ kind: "blocked", reviews: [], offers: [] });
      expect(await f.tick()).toMatchObject({ ok: true, value: [], check: { kind: "blocked" } });
      await f.untouched();
    });
  }

  test(host + " never routes a stale changes request as a current review", async () => {
    const f = await fixture(host, "changes-requested", { stale: true, label: true });
    expect(await f.wait()).toMatchObject({ settled: true, value: { kind: "blocked", reviews: [], offers: [] } });
    await f.untouched();
  });

  test(host + " rechecks discussions before reserving an eligible auto offer", async () => {
    const f = await fixture(host, "approved");
    const { read } = f.deps;
    f.deps.read = async (nonce, verify, request) => {
      if (request) f.sample.checkouts[0]!.pr!.reviewThreads = { total: 1, unresolved: 1, outdatedUnresolved: 0 };
      return read(nonce, verify, request);
    };
    expect(unwrap(await f.tick())).toMatchObject([{ state: "refused" }]);
    await f.untouched();
  });

  for (const reason of ["review-required", "changes-requested", "hold-for-review"] as const) {
    test(host + " surfaces " + reason + " at the current head without scheduling a babysitter", async () => {
      const f = await fixture(host, reason === "hold-for-review" ? "approved" : reason, {
        blocked: reason === "review-required", unresolved: reason === "changes-requested", label: reason === "hold-for-review",
      });
      f.sample.projectShip = "auto";
      const review = { spec: "alpha", group: "A", number: 13, head: f.choice.assignment.head, reason };
      const check = { kind: "review", reviews: [review], offers: [] };
      expect(await f.wait()).toMatchObject({ settled: true, value: check });
      expect(await f.tick()).toMatchObject({ ok: true, value: [], check });
      await f.untouched();
    });
  }

  test(host + " keeps a missing review on hold even in an auto pass", async () => {
    const f = await fixture(host, "none");
    f.request.mode = "auto";
    f.state.request += " auto";
    expect(await f.check()).toMatchObject({ kind: "ready", reviews: [], offers: [{ hold: true }] });
    expect((await f.ask()).question).toContain('"hold":true');
    await f.untouched();
  });

  test(host + " exact approval makes auto eligible but cannot approve the controller pass", async () => {
    const f = await fixture(host, "approved");
    f.request.mode = "auto";
    f.state.request += " auto";
    f.state.answer = "";
    expect(await f.check()).toMatchObject({
      kind: "ready", reviews: [], offers: [{ hold: false, request: { source: { runtime: host } } }],
    });
    expect((await f.ask()).question).toContain('"hold":false');
    expect((await f.run()).ok).toBeFalse();
    await f.untouched();
  });

  test(host + " preserves an explicit hold over both exact approval and project auto", async () => {
    const f = await fixture(host, "approved");
    f.sample.projectShip = "auto";
    expect((await f.ask()).question).toContain('"hold":true');
    await f.untouched();
  });
}
