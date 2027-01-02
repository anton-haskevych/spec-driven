import { releaseReasons } from "../context/release-lines";
import { expect, test } from "bun:test";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { phaseStage } from "../plan/phase-stage";
import { readWritablePlan } from "../plan/state-source";
import { viewOfTexts, fakeRecord, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { unsentChanges } from "../record/unsent";
import { settleLive } from "../sync/settle-live";
import { releaseChecks } from "../sync/release-observe";
import { parseSettings, publishedSettings, SETTINGS_FILE } from "../playbook/settings";
import { gitAt } from "../core/git";
import { documentsAt } from "../mainline/main-documents";
import { withCommits } from "./committed-tree";
import { stubRunner } from "./stub-runner";
import { confirmRelease, releaseCoverage } from "../plan/ops/confirm-release";
import { writeRecord } from "../record/write";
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
  const state = { result: "pending" as "pending" | "failure" | "success", empty: false, online: true, rebased: false, source: false, current: true, settings: settings() };
  const run = { id: 1, workflow: 2, name: "Publish", started: start - 1, sha: first.mergedSha, branch: "main" };
  const github = {
    mergeDetails: async () => state.online ? { time, files: state.rebased ? ["infra/earlier", "app.ts"] : ["app.ts"] } : undefined,
    runs: async (sha: string) => {
      calls++;
      if (!state.online) return;
      return state.empty ? [] : [{ ...run, sha, result: state.result }];
    },
    successes: async () => [],
  };
  const settle = () => settleLive({ hub, project, record, view: view(), at, now: () => at, github, source: state.source,
    policy: state.settings, paths: sha => sha === second.mergedSha ? ["infra/config"] : ["app.ts"],
    contains: () => "yes", current: () => state.current ? { allowed: ["done"], blocked: new Set() } : undefined });
  const origin = originPorts(fakeOrigin(), () => at);
  const refresh = async (readOnly = false) => {
    // Also one that failed is tried again after this. What changed since is a commit on main here.
    at += 5 * 60_000;
    const main = { name: "main", tip: new Bun.SHA1().update(JSON.stringify([state.settings, state.source, record.tip])).digest("hex"), person: "someone", subject: "work" };
    let isDue = false;
    const upkeep = upkeepOn(hub, project, { ...origin, settle,
      async remote(known) {
        const read = await origin.remote(known);
        return read.ok ? { ok: true, value: { ...read.value, main } } : read;
      }, settleSoon: () => void (isDue = true) });
    await upkeep.refresh({ every: 0, ...(readOnly && { writes: false }) });
    // The process that a round starts.
    if (isDue) await upkeep.settle();
    return isDue;
  };
  const stage = () => phaseStage(readWritablePlan(view(), "x")!.phases[0]!, undefined, false);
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
  expect(releaseReasons(readWritablePlan(f.view(), "x")!, valueOf(releaseChecks(f.hub, project))).get("1")).toBe("#1 release failed: Publish");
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
  expect(await f.refresh()).toBeTrue();
  expect(f.calls()).toBe(0);
  f.state.source = false;
  f.state.online = false;
  expect(await f.refresh()).toBeTrue();
  f.state.online = true;
  f.state.settings = parseSettings("---\ndeploy: nonsense\n---");
  expect(await f.refresh()).toBeTrue();
  expect(f.view().doc(phaseDocPath("x", "1"))).not.toHaveProperty("deployed");
  expect(f.stage()).toBe("merged");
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

test.each([false, true])("published manual paths keep a merged phase waiting until confirmation (empty runs %s)", async empty => {
  using f = fixture();
  const repo = withCommits(stubRunner([[["git", "rev-parse", "--show-prefix"], {}]]));
  const published = (gate?: string) => {
    const tip = (gate ? "e" : "f").repeat(40);
    repo.write(tip, SETTINGS_FILE, `---
deploy:
  paths: ["ops/**", "infra/**"]
${gate ? "  gate: " + gate : ""}
---`);
    const docs = valueOf(documentsAt(gitAt("/repo", repo.runner), tip));
    return publishedSettings(docs);
  };
  f.state.result = "success";
  f.state.empty = empty;
  // Both merges qualified under an earlier policy, but publication was interrupted.
  f.state.settings = parseSettings("---\ndocs: main\nboard: { record: on }\n---");
  f.state.current = false;
  await f.refresh();
  expect(valueOf(releaseChecks(f.hub, project)).get(second.mergedSha)?.settled).toBeTrue();
  expect(f.waiter()).toBeFalse();
  f.state.current = true;
  f.state.settings = published("replacement");
  expect(f.state.settings.problems).toEqual([]);
  expect(f.state.settings.settings.deploy).toEqual({ paths: ["ops/**", "infra/**"], gate: "replacement" });
  await f.refresh();
  expect(f.stage()).toBe("merged");
  expect(valueOf(releaseChecks(f.hub, project)).get(second.mergedSha)?.reason).toBe("awaiting gate replacement");
  f.state.settings = published();
  expect(f.state.settings.problems).toEqual([]);
  expect(f.state.settings.settings).toMatchObject({ docs: "main", board: { record: true } });
  expect(f.state.settings.settings.deploy).toEqual({ paths: ["ops/**", "infra/**"] });
  await f.refresh();
  const checks = valueOf(releaseChecks(f.hub, project));
  expect(checks.get(first.mergedSha)?.settled).toBeTrue();
  expect(checks.get(second.mergedSha)?.reason).toBe("awaiting manual release");
  expect(f.stage()).toBe("merged");
  expect(f.waiter()).toBeFalse();
  const day = "2026-12-27";
  const plan = confirmRelease({ spec: "x", phase: "1", coverage: releaseCoverage(phase), day });
  expect((await writeRecord(f.record, plan, { validate: validateRecordDoc })).kind).toBe("landed");
  await f.refresh();
  expect(f.waiter()).toBeTrue();
  expect(readWritablePlan(f.view(), "x")!.phases[0]).toMatchObject({ deployed: day, merges: [first, second] });
  expect(f.view().doc(specDocPath("x"))).toMatchObject({ layout: 8, status: "done" });
  expect(f.view().doc(specDocPath("y"))).toHaveProperty("layout", 4);
});
