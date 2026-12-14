import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import type { ConfirmDeployment } from "../commands/managed-completion";
import { phaseDocPath, prDocPath, questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { SETTINGS_FILE } from "../playbook/settings";
import { readRecord } from "../record/read";
import { runPhaseDeployedCommand, type DeploymentBinding } from "../runtime/codex/phase-deployed-command";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath, target } from "./claims-managed-fixture";
import { docOf, fakeRecordReadPort, seedRecord } from "./fake-record";
import { floor, holder, now, progressFixture } from "./managed-progress-fixture";
import { phaseDoc, prDoc, questionDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const day = "2026-12-10";
const head = "a".repeat(40);
const args = ["phase", "deployed", target.spec, target.phase, "--date", day];
const reply = ["reply", "phase-deployed"];
const path = phaseDocPath(target.spec, target.phase);
const complete = { ...phaseDoc({ code: false, tasks: [task({ done: true, evidence: day })] }), extra: "keep" };
const proof: ConfirmDeployment = scope => ({ ok: true, value: { scope, kind: "user-confirmed", by: "Reviewer" } });
let tree: Tree;
beforeEach(() => { tree = createTree("phase-deployed-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const { dir, record, base, observed, deps } = progressFixture(tree);
  const tip = seedRecord(record, { [path]: complete });
  const file = join(dir, ".git", "proposal");
  if (!base.expected.originKey) throw Error("missing fixture origin");
  const pin = { binding: "invocation", originalTurn: "first", originKey: base.expected.originKey, head,
    branch: "refs/heads/main", socket: ["daemon"], floor: ["writer"] };
  const turn = { request: args.join(" "), question: "", answer: "Yes, record this deployment", current: true };
  const bind = async (stage: "question" | "reply"): Promise<DeploymentBinding> => {
    const saved = stage === "reply" ? readIfPresent(file) : undefined;
    let expected = saved;
    observed.plans = planSourceOf(readRecord(fakeRecordReadPort(record), { fetch: true, now: now() }));
    return {
      cwd: dir, pin, deps, file, saved,
      current: () => turn.current && readIfPresent(file) === expected,
      refresh: async () => turn.current,
      matchesRequest: text => text === turn.request,
      matchesQuestion: text => text === turn.question,
      matchesAnswer: text => text === turn.answer,
      consume() {
        if (!saved || !changeIfUnchanged(file, saved, "spent")) return false;
        expected = "spent";
        return true;
      },
    };
  };
  const run = (argv = args, read = proof) => runPhaseDeployedCommand(argv, read, bind);
  async function preview(read = proof) {
    const result = await run(args, read);
    if (!result.ok || result.value.kind !== "question") throw Error(JSON.stringify(result));
    turn.question = result.value.finalAnswer;
    return turn.question;
  }
  return { run, preview, file, tip, turn, record, pin, observed };
}

test("preview needs independent deployment evidence and an exact immediate reply records only the marker and stamp", async () => {
  const { run, preview, record, tip, file } = fixture();
  const commits = record.commits.size;
  const question = await preview();
  expect(question).toContain("alpha phase 1");
  expect(question).toContain(day);
  expect(question).toContain("Reviewer");
  expect(question).toContain(head);
  expect(record.commits.size).toBe(commits);
  expect(record.tip).toBe(tip);
  expect(docOf(record, sessionDocPath(claimant))).toBeUndefined();
  expect(await run(reply)).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toEqual({ ...complete, deployed: day });
  expect(docOf(record, sessionDocPath(claimant))).toMatchObject({ ref: claimant, host: holder.host, who: holder.user });
  expect(readIfPresent(file)).toBe("spent");
  expect((await run(reply)).ok).toBeFalse();
  expect(record.commits.size).toBe(commits + 1);
});

test("command arguments cannot supply proof, permission, a landing option or a different target", async () => {
  const { run, file, record, tip } = fixture();
  expect(await runPhaseDeployedCommand(args)).toMatchObject({ ok: false, reason: expect.stringContaining("receipt") });
  expect((await runPhaseDeployedCommand(reply)).ok).toBeFalse();
  for (const argv of [args.slice(0, 4), [...args, "--land"], [...args, "--approved"], [...args, "--by", "Reviewer"],
    [...args, "--gate", "prod"], [...reply, "yes"], [...args.slice(0, 5), "2026-02-29"],
    args.with(2, "../alpha"), args.with(3, "phase-1"), args.with(3, "2"), args.with(5, "2026-12-09")]) {
    expect((await run(argv)).ok).toBeFalse();
  }
  expect(existsSync(file)).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("a missing or mismatched receipt never produces a proposal", async () => {
  const { run, file, record, tip } = fixture();
  for (const mismatch of [{ originKey: "other" }, { phase: "2" }, { phaseVersion: "old" }, { recordHead: "old" },
    { head: "different" }, { claimSha: "displaced" }, { day: "2026-12-01" }, { spec: "other" }]) {
    expect((await run(args, scope => proof({ ...scope, ...mismatch }))).ok).toBeFalse();
  }
  expect((await run(args, () => ({ ok: false, reason: "missing" }))).ok).toBeFalse();
  expect((await run(args, () => { throw Error("unavailable"); })).ok).toBeFalse();
  expect((await run(args, scope => ({ ok: true, value: { kind: "user-confirmed", scope, by: " " } }))).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("only the identical proposal, live evidence and exact user answer can be consumed", async () => {
  const { run, turn, preview, record, tip, pin, file } = fixture();
  const original = await preview();
  const proposal = readIfPresent(file);
  turn.answer = "yes";
  expect((await run(reply)).ok).toBeFalse();
  turn.answer = "Yes, record this deployment";
  turn.question += " edited";
  expect((await run(reply)).ok).toBeFalse();
  turn.question = original;
  expect((await run(reply, () => ({ ok: false, reason: "lost proof" }))).ok).toBeFalse();
  expect((await run(reply, scope => ({ ok: true, value: { kind: "user-confirmed", scope, by: "Other" } }))).ok).toBeFalse();
  pin.originalTurn = "another";
  expect((await run(reply)).ok).toBeFalse();
  pin.originalTurn = "first";
  expect(readIfPresent(file)).toBe(proposal);
  expect(record.tip).toBe(tip);
  tree.write(".git/proposal", JSON.stringify({ args, fingerprint: "substitute" }));
  expect((await run(reply)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("a gate receipt must match the configured gate and merged PR and still needs explicit approval", async () => {
  const { record, run, preview, turn, file } = fixture();
  const mergedSha = "e".repeat(40);
  const pr = prDoc({ group: "default", branch: "main", state: "merged", number: 42, headRefOid: head, mergedSha });
  const prPath = prDocPath(target.spec, pr.group);
  const code = phaseDoc({ tasks: [task({ done: true, evidence: head + " on origin/main" })] });
  const tip = seedRecord(record, { [path]: code, [prPath]: pr });
  const gate: ConfirmDeployment = scope => ({ ok: true, value: { scope, kind: "deploy-gate-passed", gate: "prod", pr: 42, mergedSha } });
  expect((await run(args, gate)).ok).toBeFalse();
  tree.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\ndeploy:\n  paths: [infra/]\n  gate: prod\n---\n");
  expect((await run(args, scope => ({ ok: true, value: {
    scope, kind: "deploy-gate-passed", gate: "prod", pr: 41, mergedSha,
  } }))).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  expect(await preview(gate)).toContain("PR #42");
  turn.answer = "Approved";
  expect((await run(reply, gate)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  turn.answer = "Yes, record this deployment";
  expect((await run(reply, gate)).ok).toBeTrue();
  expect(docOf(record, path)).toEqual({ ...code, deployed: day });
  expect(docOf(record, prPath)).toEqual(pr);
});

test("incomplete, already marked, conflicting and parked phases cannot request approval", async () => {
  const { record, run, file } = fixture();
  for (const phase of [phaseDoc(), { ...complete, deployed: day }, { ...complete, deployed: "2026-12-09" },
    { ...complete, parks: [{ question: "Wait?", parkedAt: now().toISOString() }] }]) {
    const tip = seedRecord(record, { [path]: phase });
    expect((await run()).ok).toBeFalse();
    expect(record.tip).toBe(tip);
    expect(existsSync(file)).toBeFalse();
  }
});

test("a changed board, offline read or displaced claim cannot reuse approval or queue a write", async () => {
  const { preview, run, record, observed, file, tip } = fixture();
  await preview();
  const saved = readIfPresent(file);
  record.offline = true;
  expect((await run(reply)).ok).toBeFalse();
  record.offline = false;
  const prior = observed.remoteDocuments;
  observed.remoteDocuments = [];
  expect((await run(reply)).ok).toBeFalse();
  observed.remoteDocuments = prior;
  expect(record.tip).toBe(tip);
  const changed = seedRecord(record, { [questionDocPath("alpha", "q1")]: questionDoc({ about: "alpha#2" }) });
  expect((await run(reply)).ok).toBeFalse();
  expect(readIfPresent(file)).toBe(saved);
  expect(record.tip).toBe(changed);
  expect(existsSync(join(tree.root, ".git/spec-board/outbox"))).toBeFalse();
});

test("losing the board lease at push does not retry approval against a new record", async () => {
  const { preview, run, file, record } = fixture();
  await preview();
  const other = questionDocPath("alpha", "q1");
  record.racerBeforeNextPush = () => seedRecord(record, { [other]: questionDoc() });
  expect(await run(reply)).toMatchObject({ ok: false, reason: expect.stringContaining("unconfirmed") });
  expect(docOf(record, other)).toEqual(questionDoc());
  expect(docOf(record, path)).toEqual(complete);
  expect(docOf(record, sessionDocPath(claimant))).toBeUndefined();
  expect(readIfPresent(file)).toBe("spent");
  expect((await run(reply)).ok).toBeFalse();
});

for (const displaced of [claimPath, floor]) {
  test("loss of " + displaced + " during confirmation blocks the board push", async () => {
    const { preview, run, record, tip } = fixture();
    await preview();
    expect((await run(reply, scope => { tree.write(displaced, "{}"); return proof(scope); })).ok).toBeFalse();
    expect(record.tip).toBe(tip);
    expect(docOf(record, path)).toEqual(complete);
  });
}
