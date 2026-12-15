import { afterEach, beforeEach, expect, test } from "bun:test";
import { CLAIM_REFS } from "../claims/remote-payload";
import { heldPrCheck } from "./support/crew/held-pr-close-out";
import { managedCheck, managedTick } from "./support/crew/managed-tick";
import { managedWait } from "./support/crew/managed-wait";
import { validReservation } from "../crew/worker-ownership";
import type { WorkerTrial } from "./support/runtime/codex/worker-reconnect";
import { heldCrew } from "./crew-held-pr-fixture";
import { unwrap } from "./crew-tick-fixture";
import { fakeClock } from "./fake-clock";
import { claimDocument } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-held-"); });
afterEach(() => tree.cleanup());

const merge = "a".repeat(40);
const gate = "publish";
async function setup(deployGate: string | null = gate) {
  const f = await heldCrew(tree, deployGate);
  const { base, branch, head, path } = f;
  const ref = "refs/heads/" + branch;
  const main = "refs/heads/" + base.branch;
  const reviewedTree = "d".repeat(40);
  const git = { branchHead: head, ancestor: 0, includesHead: 0, dirty: "", base: "", extra: "",
    parents: base.head, common: base.head, tree: reviewedTree, treeError: "" };
  f.input.runner = gitStub({ commonDir: f.controller.common, toplevel: path, head, branch, answers: [
    [["git", "remote", "get-url", "--all", "origin"], { stdout: base.url }],
    [["git", "symbolic-ref", "-q", "HEAD"], { stdout: ref }],
    [["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"], { get stdout() { return git.dirty; } }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", head, merge], { get code() { return git.includesHead; } }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", merge, merge], { get code() { return git.ancestor; } }],
    [["git", "--no-replace-objects", "rev-parse", "--verify", head + "^{tree}"], { stdout: reviewedTree }],
    [["git", "--no-replace-objects", "merge-base", "--all", head, merge], { get stdout() { return git.common; } }],
    [["git", "--no-replace-objects", "show", "-s", "--format=%P%n%T", merge, "--"], {
      get stdout() { return git.parents + "\n" + git.tree; }, get stderr() { return git.treeError; },
    }],
    [["git", "ls-remote", "--symref", "origin", "HEAD", main, ref, CLAIM_REFS + "/*"], { get stdout() {
      const tip = git.base || base.head;
      const source = git.branchHead ? git.branchHead + "\t" + ref + "\n" : "";
      return `ref: ${main}\tHEAD\n${tip}\tHEAD\n${tip}\t${main}\n${source}${git.extra}`;
    } }],
  ] });
  return { ...f, git };
}

test("a controlled hold survives the scheduler and closes only on a verified review hold and exact archive", async () => {
  const f = await setup();
  expect(f.handle.reservation.heldPr).toEqual({
    number: 13, origin: "/origin", head: f.head, base: "main", baseHead: f.base.head, deployGate: gate,
  });
  const verdict = { kind: "ok", report: "PR #13 held for review at " + f.head };
  expect(unwrap(await managedTick(f.input, { ...f.checks, launch: f.ports.launch }))).toBeEmpty();
  expect(unwrap(await managedCheck(f.input, f.checks))).toMatchObject({ kind: "close-out", workers: [{ verdict }] });
  expect(await f.observe()).toMatchObject({ capacity: "hold", verdict });
  expect(f.archived).toBeEmpty();
  expect(unwrap(await f.archive())).toMatchObject({ kind: "closed", capacity: "release", verdict });
  expect(f.archived).toHaveLength(1);
  expect(await f.stored()).toBeEmpty();
});

test("an independent merge waits for the matching gate on the actual merge commit", async () => {
  const f = await setup();
  f.merged(merge);
  f.git.branchHead = "";
  const clock = fakeClock();
  const waiting = { kind: "waiting", deployment: gate };
  expect(unwrap(await managedWait(f.input, f.checks, { clock, intervalMs: 10, timeoutMs: 20 }))).toMatchObject({
    settled: false, value: { kind: "wait", workers: [{ verdict: waiting }] },
  });
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", verdict: waiting });
  f.checkout.deployment = { gate, mergeCommit: f.head, status: "live" };
  expect(await f.observe()).toMatchObject({ verdict: waiting });
  f.checkout.deployment.mergeCommit = merge;
  f.checkout.deployment.status = "pending";
  expect(await f.observe()).toMatchObject({ verdict: waiting });
  f.checkout.deployment.status = "failed";
  expect(await f.observe()).toMatchObject({ kind: "attention" });
  expect(f.archived).toBeEmpty();
  f.checkout.deployment.status = "live";
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "release", verdict: {
    kind: "ok", report: "PR #13 independently merged at " + merge,
  } });
  expect(await f.stored()).toBeEmpty();
});

type Fixture = Awaited<ReturnType<typeof setup>>;
async function squashFixture() {
  const f = await setup(null);
  f.squashed(merge);
  f.git.includesHead = 1;
  return f;
}

const squashFailures: Record<string, (f: Fixture) => void> = {
  "missing observed method": f => { delete f.pr.mergeMethod; },
  "observed rebase": f => { f.pr.mergeMethod = f.doc.method = "rebase"; },
  "recorded rebase": f => { f.doc.method = "rebase"; },
  "missing recorded SHA on merged record": f => { delete f.doc.mergedSha; },
  "missing listed SHA": f => { delete f.row.mergeCommit; },
  "missing PR merge SHA": f => { delete f.pr.mergeCommit; },
  "different listed SHA": f => { f.row.mergeCommit = f.head; },
  "missing approval": f => { f.pr.review = "none"; },
  "missing reviewed head": f => { delete f.pr.reviewedHead; },
  "different reviewed head": f => { f.pr.reviewedHead = merge; },
  "conflicting review": f => { f.row.review = "changes-requested"; },
  "advanced PR": f => { f.row.headRefOid = f.pr.headRefOid = f.pr.reviewedHead = merge; },
  "wrong base ref": f => { f.pr.baseRefOid = f.head; },
  "different common ancestor": f => { f.git.common = f.head; },
  "ambiguous common ancestor": f => { f.git.common += "\n" + f.head; },
  "extra parent": f => { f.git.parents += " " + f.head; },
  "changed tree": f => { f.git.tree = merge; },
  "unverified tree": f => { f.git.treeError = "warning"; },
  "failed Git ancestry read": f => { f.git.ancestor = 128; },
  "new remote head": f => { f.git.branchHead = merge; },
  "new remote claim": f => { f.git.extra = merge + "\trefs/spec-claims/alpha/pr-A\n"; },
  "unverified cleanup": f => { f.native.state.child = true; },
};

test.each(Object.keys(squashFailures))("%s blocks squash archive", async fault => {
  const f = await squashFixture();
  squashFailures[fault]!(f);
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
  expect(f.archived).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});

test("a legacy hold without the approved base stays reserved after a squash", async () => {
  const f = await squashFixture();
  const check = heldPrCheck(f.sample, f.input.runner);
  expect(check(f.handle)?.kind).toBe("ok");
  const legacy = structuredClone(f.handle);
  const pin = legacy.reservation.heldPr!;
  delete pin.baseHead;
  expect(validReservation(legacy.reservation)).toBeTrue();
  expect(check(legacy)).toBeUndefined();
  pin.baseHead = "0".repeat(40);
  expect(validReservation(legacy.reservation)).toBeFalse();
});

test("a squash still waits for claim release and rechecks Git after archive", async () => {
  const f = await squashFixture();
  f.sample.inputs.documents = [claimDocument({ phase: "pr-a", ref: f.handle.session })];
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", verdict: { kind: "waiting", claim: "pr-A" } });
  expect(f.archived).toBeEmpty();
  f.sample.inputs.documents = [];
  expect(unwrap(await managedCheck(f.input, f.checks))).toMatchObject({ kind: "close-out", workers: [{ verdict: { kind: "ok" } }] });
  const archive = f.trial.archive!;
  f.trial.archive = (...args) => {
    f.git.branchHead = merge;
    return archive(...args);
  };
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
  expect(f.archived).toHaveLength(1);
  expect(await f.stored()).toMatchObject([{ state: "archive-pending", handle: f.handle }]);
});

const failures: Record<string, (f: Fixture) => void> = {
  "reassigned spec": f => f.reassign("taras"),
  "stale board owner": f => { f.sample.inputs.nodes.get("alpha")!.meta.owner = "taras"; },
  "invalid owner": f => { f.sample.inputs.nodes.get("alpha")!.meta.ownerInvalid = true; },
  "reopened checkout phase": f => { f.checkout.checkout.groups.get("A")!.phases[0]!.done = false; },
  "reassigned phase checkout": f => { f.sample.inputs.joinedActivity.get("alpha#1")!.tickedIn = ["/another"]; },
  "ambiguous checkout": f => { f.sample.inputs.joinedActivity.get("alpha#1")!.tickedIn.push("/another"); },
  "missing open group": f => { f.sample.inputs.joinedActivity = new Map(); },
  "wrong PR": f => { f.pr.number++; },
  "moved head": f => { f.row.headRefOid = f.pr.headRefOid = merge; },
  "unheld": f => { f.pr.labels = []; },
  "red checks": f => { f.pr.checks[0]!.bucket = "fail"; },
  "changes requested": f => { f.row.review = f.pr.review = "changes-requested"; },
  "missing claim coverage": f => { f.sample.inputs.remoteDocuments = undefined; },
  "dirty status": f => { f.git.dirty = "?? scratch\0"; },
  "stale remote": f => { f.git.branchHead = merge; },
  "remote claim ref": f => { f.git.extra = merge + "\trefs/spec-claims/alpha/pr-A\n"; },
  "missing open branch": f => { f.git.branchHead = ""; },
  "unrelated merge": f => { f.merged(merge); f.git.includesHead = 1; },
  "unreachable merge": f => { f.merged(merge); f.git.ancestor = 1; },
  "stale main": f => { f.merged(merge); f.git.base = f.head; },
  "different merge": f => { f.merged(merge); f.row.mergeCommit = f.head; },
  "moved branch after merge": f => { f.merged(merge); f.git.branchHead = merge; },
  "different deployment policy": f => { f.merged(merge); f.checkout.deployGate = gate; },
  "unverified descendants": f => { f.native.state.child = true; },
};

test.each(Object.keys(failures))("%s blocks private PR archive", async fault => {
  const f = await setup(null);
  failures[fault]!(f);
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
  expect(f.archived).toBeEmpty();
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});

test("an independent merge can retire the flight while the same crew still owns the spec", async () => {
  const f = await setup(null);
  f.merged(merge);
  f.doc.state = "merged";
  f.sample.inputs.joinedActivity = new Map();
  f.reassign("taras");
  expect(unwrap(await f.archive())).toMatchObject({ kind: "attention", capacity: "hold" });
  expect(f.archived).toBeEmpty();
  f.reassign("anton-dev");
  expect(unwrap(await f.archive())).toMatchObject({ kind: "closed", capacity: "release" });
});

test("local and remote PR claims override an idle worker even after merge", async () => {
  const f = await setup(null);
  f.merged(merge);
  const document = claimDocument({ phase: "pr-a", ref: f.handle.session });
  const held = { capacity: "hold", verdict: { kind: "waiting", claim: "pr-A" } };
  f.sample.inputs.documents = [document];
  expect(unwrap(await f.archive())).toMatchObject(held);
  f.sample.inputs.documents = [claimDocument({ phase: "1", ref: f.handle.session })];
  expect(unwrap(await f.archive())).toMatchObject(held);
  f.sample.inputs.documents = [];
  f.sample.inputs.remoteDocuments = [{ document, holder: { user: "anton", host: "other" }, sha: merge }];
  expect(unwrap(await f.archive())).toMatchObject(held);
  f.sample.inputs.remoteDocuments = [];
  expect(f.archived).toBeEmpty();
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "release" });
});

test("an archive acknowledgement cannot consume a slot after the checkout changes", async () => {
  const f = await setup();
  const archive = f.trial.archive!;
  f.trial.archive = (...args) => {
    f.git.dirty = "?? late\0";
    return archive(...args);
  };
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
  expect(f.archived).toHaveLength(1);
  expect(await f.stored()).toMatchObject([{ state: "archive-pending", handle: f.handle }]);
});

test("a lost archive reply needs the exact receipt and fresh evidence after restart", async () => {
  const f = await setup(null);
  f.merged(merge);
  let acknowledgement: WorkerTrial["receipt"];
  f.trial.archive = async request => {
    acknowledgement = { ...request, outcome: "acknowledged" };
    return { ok: false, reason: "lost" };
  };
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", worker: { state: "control-outcome-unknown" } });
  if (!acknowledgement) throw Error("expected an archive request");
  expect(unwrap(await f.reconnect(f.handle, { ...acknowledgement, id: "other" }))).toMatchObject({ capacity: "hold" });
  f.git.ancestor = 1;
  expect(unwrap(await f.reconnect(f.handle, acknowledgement))).toMatchObject({ capacity: "hold" });
  f.git.ancestor = 0;
  expect(unwrap(await f.reconnect(f.handle, acknowledgement))).toMatchObject({ capacity: "release" });
  expect(await f.stored()).toBeEmpty();
});

test("a new claim on the final read keeps the acknowledged slot reserved", async () => {
  const f = await setup(null);
  f.merged(merge);
  const read = f.ports.read;
  let after = 0;
  f.ports.read = async (...args) => {
    if (f.archived.length && ++after === 2) f.sample.held = [f.choice.target];
    return read(...args);
  };
  expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", verdict: { kind: "waiting", claim: "pr-A" } });
  expect(await f.stored()).toMatchObject([{ state: "archive-pending", handle: f.handle }]);
});

test("a changed Git observation during a managed check invalidates the earlier hold", async () => {
  const f = await setup();
  const read = f.checks.read;
  let calls = 0;
  f.checks.read = (...args) => {
    if (++calls === 2) f.git.branchHead = merge;
    return read(...args);
  };
  expect((await managedCheck(f.input, f.checks)).ok).toBeFalse();
  expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
});
