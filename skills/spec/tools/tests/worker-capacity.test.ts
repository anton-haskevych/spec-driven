import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { RunResult } from "../core/run";
import { parseAgents } from "../sessions/agents";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";
import { missingWorkerRoster } from "./worker-capacity-fixture";
import { receiptFixture } from "./worker-receipt-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-capacity-"); });
afterEach(() => tree.cleanup());

function trial(roster: Partial<RunResult>) {
  const f = receiptFixture(tree);
  const runner = f.host.runner;
  f.host.runner = { run(argv, options) {
    if (argv.join(" ") === "claude agents --json --all") return { code: 0, stdout: "[]", stderr: "", ...roster };
    return runner.run(argv, options);
  } };
  return { ...f, async reason() {
    const result = await f.ask();
    if (result.ok) throw Error("unexpected invitation");
    expect(result.capacity).toBe("hold");
    expect(result.reason).not.toContain("private-");
    expect(result.reason).not.toContain(tree.root);
    expect(f.transport.opens).toBe(0);
    expect(f.saved()).toBeUndefined();
    return result.reason;
  } };
}

test("a fully decoded roster can still have blocked and uncertain jobs on missing checkouts", async () => {
  const rows = missingWorkerRoster(tree.root);
  const stdout = JSON.stringify(rows);
  const parsed = parseAgents(stdout);
  if (!parsed.ok) throw Error(parsed.reason);
  expect(parsed.value).toHaveLength(34);
  expect(parsed.value.slice(0, 2).map(row => [row.state, row.pid])).toEqual([["blocked", undefined], ["unknown", undefined]]);
  const reason = await trial({ stdout }).reason();
  expect(reason).toContain("34/34");
  expect(reason).toContain("blocked 1");
  expect(reason).toContain("unknown state 1");
  expect(reason).toContain("unavailable directories 2");
  expect(reason).toContain("without a PID 2");
  expect(reason).toContain("claude agents --json --all");
});

test("roster failures explain command, decoding and identity problems without exposing the records", async () => {
  const row = missingWorkerRoster(tree.root)[0]!;
  expect(await trial({ code: 1, stderr: "private-error" }).reason()).toContain("roster unavailable");
  expect(await trial({ stdout: "private-invalid" }).reason()).toContain("JSON list");
  expect(await trial({ stdout: JSON.stringify([row, {}]) }).reason()).toContain("1/2");
  expect(await trial({ stdout: JSON.stringify([row, row]) }).reason()).toContain("Duplicate Claude session");
  expect(await trial({ stdout: JSON.stringify([row, { ...row, sessionId: "private-other" }]) }).reason())
    .toContain("duplicate Claude background job");
  expect((await trial({ stdout: JSON.stringify([{ ...row, state: "done" }, ...missingWorkerRoster(tree.root).slice(2)]) }).ask()).ok)
    .toBeTrue();
});

test("missing native coverage, stale controller and failed package verification remain distinct", async () => {
  const f = trial({});
  const { snapshot } = f.registry.live;
  const coverage = snapshot.coverage;
  snapshot.coverage = [];
  expect(await f.reason()).toContain("session coverage incomplete");
  snapshot.coverage = coverage;
  f.registry.row.status = "idle";
  expect(await f.reason()).toContain("bind the active controller");
  f.registry.row.status = "busy";
  f.state.active = false;
  expect(await f.reason()).toContain("Controller selection changed");
});

test("a missing native directory and an existing directory with no readable Git root both hold", async () => {
  const f = trial({});
  const { snapshot } = f.registry.live;
  const peer = runtimeSession({ ...f.registry.row.ref, id: "private-peer" }, { cwd: join(tree.root, "private-missing") });
  snapshot.sessions = [...snapshot.sessions, peer];
  expect(await f.reason()).toContain("Native session directory unavailable");
  const other = createTree("private-unbound-");
  try {
    peer.cwd = other.root;
    const runner = f.host.runner;
    f.host.runner = { run(argv, options) {
      if (argv[0] === "git") return { code: 1, stderr: "private-Git-error", stdout: "" };
      return runner.run(argv, options);
    } };
    expect(await f.reason()).toContain("Native session Git location unverified");
  } finally { other.cleanup(); }
});
