import { releaseLines } from "../context/release-lines";
import { expect, test } from "bun:test";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { phaseStage } from "../plan/phase-stage";
import { readWritablePlan } from "../plan/state-source";
import { viewOfTexts, fakeRecord, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { unsentChanges } from "../record/unsent";
import { settleLive } from "../sync/settle-live";
import { releaseChecks } from "../sync/release-observe";
import { parseSettings } from "../playbook/settings";
import { originPorts, fakeOrigin } from "./fake-origin";
import { upkeepOn } from "../sync/keep-current";
import { resolvePhaseRef } from "../ready/refs";
import { planSourceOf } from "../plan/read-plans";
import { specNode } from "./factories";

const first = { number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] };
const second = { number: 2, head: "c".repeat(40), mergedSha: "d".repeat(40), tasks: ["1.2"], passedGate: "publish" };
const phase = phaseDoc({ tasks: ["1.1", "1.2"].map(id => task({ id, done: true, evidence: "abc1234" })), merges: [first, second] });
const project = "github.com/test/test";
const time = "2026-12-26T00:00:00Z";
const start = Date.parse(time) + 700000;
const settings = (gate = true) => parseSettings(`---
docs: main
board:
  record: on
deploy:
  paths: ["infra/**"]
${gate ? "  gate: publish" : ""}
---`);

function fixture() {
  const folder = hubFolder(), hub = folder.open(), record = fakeRecord();
  const docs = { ...joinedDocs("x", [phase], { layout: 4, status: "active" }),
    ...joinedDocs("y", [phaseDoc({ needsDeployed: ["x#1"] })], { layout: 4 }) };
  seedRecord(record, docs);
  const view = () => viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! });
  let at = start, calls = 0;
  const state = { result: "pending" as "pending" | "failure" | "success", online: true, rebased: false, source: false, current: true, settings: settings() };
  const run = { id: 1, workflow: 2, name: "Publish", started: start - 1, sha: first.mergedSha, branch: "main" };
  const github = {
    mergeDetails: async () => state.online ? { time, files: state.rebased ? ["infra/earlier", "app.ts"] : ["app.ts"] } : undefined,
    runs: async () => { calls++; return state.online ? [{ ...run, result: state.result }] : undefined; },
    successes: async () => [],
  };
  const settle = () => settleLive({ hub, project, record, view: view(), at, now: () => at, github, source: state.source,
    evidence: { onDefault: () => "yes", inHead: () => "unknown" },
    policy: state.settings, paths: sha => sha === second.mergedSha ? ["infra/config"] : ["app.ts"],
    contains: () => true, current: () => state.current ? { allowed: ["done"], blocked: new Set() } : undefined });
  const origin = originPorts(fakeOrigin(), () => at);
  const upkeep = upkeepOn(hub, project, { ...origin, settle: async () => { await settle(); } });
  const refresh = async (readOnly = false) => {
    at += 60000;
    await upkeep.refresh({ every: 0, ...(readOnly && { writes: false }) });
  };
  const stage = () => phaseStage(readWritablePlan(view(), "x")!.phases[0]!, [], false);
  const waiter = () => {
    const plans = planSourceOf({ kind: "read", view: view(), live: true });
    const result = resolvePhaseRef("x#1", plans.state({ name: "y", dir: "/y" }), new Map([["x", specNode({ phases: plans.marks("x")! })]]));
    return result.kind === "ok" && result.phases[0]?.deployed;
  };
  return { refresh, stage, waiter, state, view, record, calls: () => calls, hub, [Symbol.dispose]: () => folder[Symbol.dispose]() };
}

test("writable refresh releases a waiter only after both PRs qualify and the write lands", async () => {
  using f = fixture();
  await f.refresh(true);
  expect(f.calls()).toBe(0);
  await f.refresh();
  expect(f.stage()).toBe("merged");
  f.state.result = "failure";
  await f.refresh();
  expect(valueOf(releaseChecks(f.hub, project)).get(first.mergedSha)?.reason).toContain("Publish");
  expect(releaseLines(readWritablePlan(f.view(), "x")!, valueOf(releaseChecks(f.hub, project)))).toEqual(["Phase 1 · merged · #1 release failed: Publish"]);
  expect(f.waiter()).toBeFalse();
  f.state.result = "success";
  f.record.offline = true;
  await f.refresh();
  expect(f.stage()).toBe("merged");
  expect(valueOf(unsentChanges(f.hub, project))).toEqual([]);
  f.record.offline = false;
  f.state.settings = settings(false);
  await f.refresh();
  expect(f.waiter()).toBeFalse();
  f.state.settings = settings();
  f.state.current = false;
  await f.refresh();
  expect(f.stage()).toBe("merged");
  f.state.current = true;
  await f.refresh();
  expect(f.waiter()).toBeTrue();
  expect(f.view().doc(specDocPath("x"))).toHaveProperty("status", "done");
  const tip = f.record.tip;
  await f.refresh();
  expect(f.record.tip).toBe(tip);
  expect(f.calls()).toBe(3);
});

test("source, unavailable GitHub and malformed settings leave the phase merged", async () => {
  using f = fixture();
  f.state.result = "success";
  f.state.source = true;
  await f.refresh();
  expect(f.calls()).toBe(0);
  f.state.source = false;
  f.state.online = false;
  await f.refresh();
  f.state.online = true;
  f.state.settings = parseSettings("---\ndeploy: nonsense\n---");
  await f.refresh();
  expect(f.view().doc(phaseDocPath("x", "1"))).not.toHaveProperty("deployed");
  expect(f.stage()).toBe("merged");
});

test("a PR outside recent lists without delivery gets exact timing and containment before the waiter can advance", async () => {
  using folder = hubFolder();
  const hub = folder.open(), record = fakeRecord();
  const producer = phaseDoc({ pr: "A", tasks: [task({ done: true, evidence: "abc1234", doneAt: "2026-12-25T23:59:00Z" })] });
  const pr = { number: 1, group: "A", branch: "feat/x-pr-a", state: "merged", mergedAt: "2026-12-26", mergedSha: first.mergedSha, headRefOid: first.head };
  seedRecord(record, { ...joinedDocs("x", [producer], { layout: 4, status: "active" }), "specs/x/prs/A.json": pr });
  const view = () => viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! });
  const github = { mergeDetails: async () => ({ time, files: ["app.ts"] }), runs: async () => [], successes: async () => [] };
  const refresh = (at: number, proven: boolean) => settleLive({ hub, project, record, view: view(), at, now: () => at, github, source: false,
    evidence: { onDefault: () => "yes", inHead: () => proven ? "yes" : "unknown" },
    policy: settings(), paths: () => ["app.ts"], contains: () => true, current: () => ({ allowed: [], blocked: new Set() }) });
  await refresh(start, false);
  expect(view().doc(phaseDocPath("x", "1"))).not.toHaveProperty("merges");
  await refresh(start + 60000, true);
  expect(view().doc(phaseDocPath("x", "1"))).toHaveProperty("merges", [first]);
  await refresh(start + 120000, true);
  expect(view().doc(specDocPath("x"))).toHaveProperty("status", "done");
});

test("an earlier gated path in a rebased PR cannot be missed by inspecting its last commit", async () => {
  using f = fixture();
  f.state.rebased = true;
  f.state.result = "success";
  await f.refresh();
  expect(f.stage()).toBe("merged");
  expect(f.calls()).toBe(0);
  expect(valueOf(releaseChecks(f.hub, project)).get(first.mergedSha)?.reason).toBe("awaiting gate publish");
});
