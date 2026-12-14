import { expect, test } from "bun:test";
import { simulateInteractiveMerge, type InteractiveMergeApproval, type InteractiveMergePort } from "../launch/interactive-merge";
import { check, prView } from "./pr-factories";

const head = "a".repeat(40);
const merged = "b".repeat(40);
const base = { head: "c".repeat(40), branch: "main", url: "/origin" };

function scenario(gate: string | null = "deploy") {
  const pin: InteractiveMergeApproval = {
    target: { mode: "babysit", spec: "alpha", phase: "A", group: "A", prNumber: 12, hold: false,
      branch: "feat/alpha-pr-a", commit: head, cwd: "/trees/a", installation: {
        source: { runtime: "codex", key: "main" }, root: "/plugin", skill: "/plugin/skills/spec/SKILL.md",
        version: "1", revision: "sha256:" + "e".repeat(64),
      } },
    delivery: { id: "reserved", root: { ref: { source: { runtime: "codex", key: "main" }, id: "first" }, firstTurn: "one" } },
    base: { ...base }, method: "squash", deployGate: gate, external: ["External"],
  };
  const approval = structuredClone(pin);
  const open: Awaited<ReturnType<InteractiveMergePort["read"]>> = {
    ...prView({ number: 12, headRefName: pin.target.branch, headRefOid: head, url: "https://example.org/pull/12",
      checks: [check(), check({ name: "External", bucket: "fail" })] }),
    baseRefOid: base.head, origin: base.url, crossRepository: false, review: "approved", reviewedHead: head,
    reviewThreads: { total: 1, unresolved: 0, outdatedUnresolved: 0 }, deployment: "clear", labels: [],
    checksHead: head, external: [...pin.external],
  };
  const close: Awaited<ReturnType<InteractiveMergePort["close"]>> = {
    pr: { ...structuredClone(open), state: "MERGED", mergeCommit: merged, baseRefOid: merged },
    method: pin.method, receipt: { delivery: structuredClone(pin.delivery), target: structuredClone(pin.target), mergeCommit: merged, claimReleased: true, safeToClose: true },
    deployment: gate === null ? null : { gate, mergeCommit: merged, status: "live" },
  };
  const attempts: InteractiveMergeApproval[] = [];
  const port: InteractiveMergePort = {
    read: async () => open,
    approval: () => approval,
    async merge(request) { attempts.push(request); return merged; },
    close: async () => close,
  };
  return { pin, approval, open, close, port, attempts, run: () => simulateInteractiveMerge(pin, port) };
}

test("only fresh approval and independent close evidence complete a simulated merge", async () => {
  for (const gate of [null, "deploy"]) {
    const f = scenario(gate);
    expect(await f.run()).toEqual({ kind: "closed", number: 12, head, method: "squash", mergeCommit: merged, deployGate: gate });
    expect(f.attempts).toEqual([f.pin]);
  }
});

test("the delivered hold survives approval, a fix and a changed head", async () => {
  for (const commit of [head, "d".repeat(40)]) {
    const f = scenario();
    f.pin.target.hold = true;
    f.approval.target.commit = commit;
    f.open.headRefOid = f.open.reviewedHead = f.open.checksHead = commit;
    expect(await f.run()).toEqual({ kind: "held" });
    expect(f.attempts).toBeEmpty();
  }
});

test("revocation during the read stops a green approved PR before the effect", async () => {
  const f = scenario();
  f.port.read = async () => { f.port.approval = () => undefined; return f.open; };
  expect(await f.run()).toEqual({ kind: "blocked" });
  expect(f.attempts).toBeEmpty();
});

test("a changed grant cannot replace delivery or policy", async () => {
  for (const change of [
    (grant: InteractiveMergeApproval) => { grant.delivery.root.firstTurn = "two"; },
    (grant: InteractiveMergeApproval) => { grant.target.cwd += "/other"; },
    (grant: InteractiveMergeApproval) => { grant.target.hold = true; },
    (grant: InteractiveMergeApproval) => { grant.base.head = head; },
    (grant: InteractiveMergeApproval) => { grant.method = "merge"; },
    (grant: InteractiveMergeApproval) => { grant.deployGate = null; },
    (grant: InteractiveMergeApproval) => { grant.external = ["*"]; },
  ]) {
    const f = scenario();
    change(f.approval);
    expect(await f.run()).toEqual({ kind: "blocked" });
    expect(f.attempts).toBeEmpty();
  }
});

test("stale, incomplete or held evidence cannot merge or certify close", async () => {
  for (const patch of [
    { number: 13 }, { origin: "/other" }, { headRefName: "feat/other" }, { headRefOid: base.head },
    { baseRefName: "release" }, { isDraft: true }, { crossRepository: true }, { deployment: "unknown" },
    { checksHead: base.head }, { checksHead: undefined }, { external: undefined }, { checks: [] },
    { checks: [check({ bucket: "running" })] }, { checks: [check({ bucket: "fail" })] },
    { review: "changes-requested" }, { review: "none" }, { reviewedHead: head.slice(0, 10) },
    { reviewThreads: undefined }, { reviewThreads: { total: 1, unresolved: 1, outdatedUnresolved: 0 } },
    { labels: ["HOLD-FOR-REVIEW"] },
  ]) {
    const before = scenario();
    Object.assign(before.open, patch);
    expect(await before.run()).toEqual({ kind: "blocked" });
    expect(before.attempts).toBeEmpty();
    const after = scenario();
    Object.assign(after.close.pr, patch);
    expect(await after.run()).toEqual({ kind: "pending" });
    expect(after.attempts).toEqual([after.pin]);
  }
});

test("only clean, mergeable and open evidence permits an attempt", async () => {
  for (const patch of [{ state: "CLOSED" }, { mergeCommit: merged }, { baseRefOid: merged },
    { mergeStateStatus: "BLOCKED" }, { mergeable: "UNKNOWN" }]) {
    const f = scenario();
    Object.assign(f.open, patch);
    expect(await f.run()).toEqual({ kind: "blocked" });
    expect(f.attempts).toBeEmpty();
  }
});

test("a lost reply or a contradictory receipt stays pending after one attempt", async () => {
  type Case = ReturnType<typeof scenario>;
  const changes: ((f: Case) => void)[] = [
    f => { f.port.merge = async request => { f.attempts.push(request); throw Error("reply lost"); }; },
    f => { f.port.close = async () => { throw Error("close read lost"); }; },
    f => { f.port.close = async () => { f.approval.target.hold = true; return f.close; }; },
    f => { f.close.pr.mergeCommit = base.head; },
    f => { f.close.pr.state = "OPEN"; },
    f => { f.close.pr.baseRefOid = base.head; },
    f => { f.close.method = "merge"; },
    f => { f.close.method = undefined; },
    f => { f.close.receipt.delivery.id = "other"; },
    f => { f.close.receipt.target.prNumber++; },
    f => { f.close.receipt.mergeCommit = head; },
    f => { f.close.receipt.claimReleased = false; },
    f => { f.close.receipt.safeToClose = false; },
    f => { f.close.deployment = null; },
    f => { f.close.deployment!.gate = "other"; },
    f => { f.close.deployment!.mergeCommit = head; },
    f => { f.close.deployment!.status = "pending"; },
  ];
  for (const change of changes) {
    const f = scenario();
    change(f);
    expect(await f.run()).toEqual({ kind: "pending" });
    expect(f.attempts).toEqual([f.pin]);
  }
});

test("the merge result must identify a new full commit in the same object format", async () => {
  for (const sha of [base.head, head, "c".repeat(7), "d".repeat(64), "0".repeat(40)]) {
    const f = scenario(null);
    f.port.merge = async request => { f.attempts.push(request); return sha; };
    f.close.pr.baseRefOid = f.close.pr.mergeCommit = f.close.receipt.mergeCommit = sha;
    expect(await f.run()).toEqual({ kind: "pending" });
    expect(f.attempts).toEqual([f.pin]);
  }
});
