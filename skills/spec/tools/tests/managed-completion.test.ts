import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { writeManagedCompletion, type CompletionRequest, type ConfirmDeployment } from "../commands/managed-completion";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import { approvalEvidence } from "../questions/gate";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { readRecord } from "../record/read";
import { verifyWriter } from "../runtime/writer-contract";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimPath, target } from "./claims-managed-fixture";
import { docOf, fakeRecordReadPort, seedRecord } from "./fake-record";
import { floor, holder, now, progressFixture } from "./managed-progress-fixture";
import { joinedDocs, phaseDoc, prDoc, questionDoc, specDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const path = phaseDocPath(target.spec, target.phase);
const spec = specDocPath(target.spec);
const registration = sessionDocPath(claimant);
const q = questionDocPath("alpha", "q1");
const day = "2026-12-10";
const head = "a".repeat(40);
const done = task({ done: true, evidence: day });
const complete = phaseDoc({ code: false, tasks: [done] });
const built = phaseDoc({ tasks: [{ ...done, evidence: head + " on origin/main" }] });
const user: ConfirmDeployment = (scope) => ({ ok: true, value: { scope, kind: "user-confirmed", by: "Reviewer" } });
let tree: Tree;
beforeEach(() => { tree = createTree("managed-completion-"); });
afterEach(() => tree.cleanup());

function fixture(phase: PhaseDoc = complete, extra: Record<string, unknown> = {}) {
  const { base, observed, deps, dir, record } = progressFixture(tree);
  seedRecord(record, { [path]: phase, ...extra });
  function refresh() {
    const read = readRecord(fakeRecordReadPort(record), { fetch: true, now: now() });
    observed.plans = planSourceOf(read);
    if (read.kind !== "read" || !record.tip) throw Error("missing fixture record");
    const phaseVersion = read.view.version(path) ?? "";
    const pinned = { ...base, phaseVersion, recordHead: record.tip };
    const verify = { ...pinned, action: "verify-phase" } as const;
    const deploy = { ...pinned, action: "deployed", day } as const;
    return { verify, deploy };
  }
  function run(request: CompletionRequest & { generation: string }, confirmDeployment?: ConfirmDeployment) {
    return withWorkspaceLease(dir, deps.runner, async (verifyLease) => {
      const boardSession = {
        own: deps.own,
        sources: deps.installations.map(({ source }) => source),
        verifyLease: () => verifyWriter({ ...deps, projectDir: dir, verifyLease }, request.generation),
      };
      return writeManagedCompletion(dir, request, { ...deps, boardSession, confirmDeployment });
    });
  }
  return { ...refresh(), record, dir, run, refresh, observed };
}

test("verification derives completion without a stamp, publication, deploy or approval", async () => {
  const { run, record, verify } = fixture(built);
  const result = await run(verify, () => { throw Error("unexpected deployment lookup"); });
  expect(result).toEqual({ ok: true, value: { kind: "unchanged", notes: ["Phase 1 complete"] } });
  expect(record.tip).toBe(verify.recordHead);
  expect(docOf(record, registration)).toBeUndefined();
  expect(docOf(record, path)).toEqual(built);
});

test("join's bare commit and a deployed prerequisite are valid evidence", async () => {
  const first = phaseDoc({ tasks: [{ ...done, evidence: head }], needsDeployed: ["2"] });
  const second = phaseDoc({ id: "2", code: false, tasks: [{ ...done, id: "2.1" }], deployed: day });
  const { run, verify } = fixture(first, joinedDocs("alpha", [first, second], { layout: RECORD_LAYOUT }));
  expect((await run(verify)).ok).toBeTrue();
});

test("a deployment patches only the day, with the actual writer's stamp", async () => {
  const original = { ...complete, extension: "keep", tasks: [{ ...done, extra: true }] };
  const { run, record, deploy, refresh } = fixture(original);
  const prior = docOf(record, spec);
  expect(await run(deploy, user)).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toEqual({ ...original, deployed: day });
  expect(docOf(record, spec)).toEqual(prior);
  expect(docOf(record, registration)).toMatchObject({ ref: claimant, host: holder.host, who: holder.user, spec: "alpha" });
  const retry = refresh().deploy;
  expect(await run(retry, user)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect((await run({ ...retry, day: "2026-12-09" }, user)).ok).toBeFalse();
  expect(record.tip).toBe(retry.recordHead);
});

test("neither request fields, merged PRs nor stale authority supply deployment evidence", async () => {
  const merged = prDoc({ group: "default", branch: "main", state: "merged", number: 42, headRefOid: head, mergedSha: "e".repeat(40) });
  const { run, record, deploy } = fixture(built, { [prDocPath("alpha", merged.group)]: merged });
  expect((await run(deploy)).ok).toBeFalse();
  for (const request of [{ ...deploy, approved: true }, { ...deploy, issue: 1 }, { ...deploy, merge: true },
    { ...deploy, day: "2026-02-29" }, { ...deploy, day: "2099-01-01" }, { ...deploy, expected: {} },
    { ...deploy, phaseVersion: "wrong" }, { ...deploy, recordHead: "wrong" }, { ...deploy, generation: crypto.randomUUID() }]) {
    expect((await run(request, user)).ok).toBeFalse();
  }
  for (const stale of [{ day: "2026-12-08" }, { claimSha: "other" }, { head: "old" }, { recordHead: "earlier" }, { phase: "2" }, { originKey: "other" }]) {
    expect((await run(deploy, (scope) => user({ ...scope, ...stale }))).ok).toBeFalse();
  }
  const gate: ConfirmDeployment = (scope) => ({ ok: true, value: {
    scope, kind: "deploy-gate-passed", gate: "production", pr: 42, mergedSha: "e".repeat(40),
  } });
  expect((await run(deploy, gate)).ok).toBeFalse();
  expect(record.tip).toBe(deploy.recordHead);
  tree.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\ndeploy:\n  paths: [infra/]\n  gate: production\n---\n");
  expect(await run(deploy, gate)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(docOf(record, prDocPath("alpha", merged.group))).toEqual(merged);
});

test("a checked box or deployment marker cannot conceal unresolved tasks", async () => {
  for (const phase of [
    phaseDoc({ tasks: [] }), phaseDoc({ deployed: day }), phaseDoc({ tasks: [done] }),
    phaseDoc({ tasks: [task({ done: true, evidence: head + " on origin/other" })] }),
    { ...complete, tasks: [{ ...done, evidence: "done" }] }, { ...complete, tasks: [{ ...done, unpushed: true }] },
    { ...complete, tasks: [{ ...done, evidence: undefined }] }, { ...complete, needs: ["missing"] },
    { ...complete, parks: [{ question: "Why?", parkedAt: now().toISOString() }] },
    phaseDoc({ ...complete, gate: "design" }),
  ]) {
    const { run, record, verify, deploy } = fixture(phase);
    expect((await run(verify)).ok).toBeFalse();
    expect((await run(deploy, user)).ok).toBeFalse();
    expect(record.tip).toBe(verify.recordHead);
  }
});

test("a dependency needs a genuine completion and required deployment, task ids remain unique", async () => {
  const needs = { ...complete, needsDeployed: ["2"] };
  for (const second of [phaseDoc({ id: "2", deployed: day }), { ...complete, id: "2", deployed: day },
    { ...complete, id: "2", tasks: [{ ...done, id: "2.1" }] }]) {
    const { run, verify } = fixture(needs, joinedDocs("alpha", [needs, second], { layout: RECORD_LAYOUT }));
    expect((await run(verify)).ok).toBeFalse();
  }
});

test("a closed gate must match its unique recorded approval, and no open question can be hidden", async () => {
  const answer = { by: "Reviewer", at: now().toISOString(), text: "Approved" };
  const gate = questionDoc({ kind: "gate", about: "alpha#1:1.1", answer });
  const phase = phaseDoc({ gate: "outward", tasks: [task({ text: "Gate: publish", done: true, evidence: approvalEvidence(gate) })] });
  for (const docs of [{}, { [q]: {} }, { [q]: { ...gate, answer: undefined } }, { [q]: { ...gate, about: "alpha#2:1.1" } },
    { [q]: { ...gate, answer: { ...answer, by: "Other" } } },
    { [q]: gate, [questionDocPath("alpha", "q2")]: { ...gate, id: "q2" } },
    { [q]: gate, [questionDocPath("alpha", "q2")]: questionDoc({ id: "q2", about: "alpha#1" }) }]) {
    const { run, record, verify } = fixture(phase, docs);
    expect((await run(verify)).ok).toBeFalse();
    expect(record.tip).toBe(verify.recordHead);
  }
  const { run, record, verify } = fixture(phase, { [q]: gate });
  expect((await run(verify)).ok).toBeTrue();
  expect(record.tip).toBe(verify.recordHead);
});

test("a legacy approval recorded at the tick matches the gate answer verbatim", async () => {
  const answer = { by: "Reviewer", at: now().toISOString(), text: "Reviewer approved on " + day };
  const question = questionDoc({ kind: "gate", about: "alpha#1:1.1", answer });
  const phase = phaseDoc({ gate: "design", tasks: [{ ...done, gate: true, evidence: answer.text }] });
  const { run, verify } = fixture(phase, { [q]: question });
  expect((await run(verify)).ok).toBeTrue();
});

test("live board and ownership are required on retries, offline work never queues", async () => {
  const { run, record, verify, deploy, observed, dir } = fixture();
  record.offline = true;
  expect((await run(deploy, user)).ok).toBeFalse();
  expect(existsSync(join(dir, ".git/spec-board/outbox"))).toBeFalse();
  record.offline = false;
  record.racerBeforeNextPush = () => seedRecord(record, { [q]: questionDoc({ about: "alpha#1" }) });
  expect((await run(deploy, user)).ok).toBeFalse();
  expect(docOf(record, path)).toEqual(complete);
  expect(docOf(record, registration)).toBeUndefined();
  expect((await run(verify)).ok).toBeFalse();
  observed.remoteDocuments = [];
  expect((await run(verify)).ok).toBeFalse();
  expect(existsSync(join(dir, claimPath + ".lock"))).toBeFalse();
});

test("displacement or writer generation change before push blocks the marker", async () => {
  for (const file of [floor, claimPath]) {
    const { run, deploy, record } = fixture();
    expect((await run(deploy, (scope) => { tree.write(file, "{}"); return user(scope); })).ok).toBeFalse();
    expect(record.tip).toBe(deploy.recordHead);
  }
});

test("foreign ownership and changed layouts refuse verification", async () => {
  const { run, verify, record, refresh } = fixture();
  seedRecord(record, { [spec]: specDoc({ name: "alpha", owner: "Other", layout: RECORD_LAYOUT }) });
  expect((await run(refresh().verify)).ok).toBeFalse();
  seedRecord(record, { [META_PATH]: { layout: RECORD_LAYOUT + 1 } });
  expect((await run(verify)).ok).toBeFalse();
});
