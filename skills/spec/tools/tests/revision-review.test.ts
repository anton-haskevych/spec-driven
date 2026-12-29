import { startHold } from "../plan/release-request";
import { readPlansAt } from "../plan/read-plans";
import { takeOnRemote } from "../claims/take-claim";
import { hubFolder } from "./hub-fixture";
import { claim } from "./factories";
import { planCommand } from "../commands/plan";
import { joinDeps } from "./command-deps";
import { docOf, fakeChanges, fakeRecordReadPort, historyOf, recordPhaseOf, seedRecord } from "./fake-record";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createTree, type Tree } from "./tree";
import { joinedDocs, phaseDoc, questionDoc, releaseRequest, specDoc, task } from "./record-factories";
import { revisionFixture } from "./revision-fixture";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const addition = { changeTask: { phase: "2", action: "add", texts: ["Keep these words"] } };

test("review survives an independent completion during publication", async () => {
  const { run, record, phases } = revisionFixture(tree);
  const path = "specs/alpha/phases/1.json";
  const phase = { ...phases[0]!, tasks: [...phases[0]!.tasks, task({ id: "1.2" })] };
  seedRecord(record, { [path]: phase });
  const preview = await run("revise", "alpha", "--file", tree.write("change.json", JSON.stringify({ planVersion: 1, changes: [addition] })));
  const done = { ...phase, tasks: [phase.tasks[0], task({ id: "1.2", done: true, evidence: "agreed" })] };
  let parent: string | undefined;
  record.racerBeforeNextPush = () => { parent = seedRecord(record, { [path]: done }); };
  expect(await run("revise", "alpha", "--file", tree.write("reviewed.json", preview), "--apply")).toMatch(/^plan: revision confirmed/);
  expect(parent).toBeDefined();
  expect(record.commits.get(record.tip!)?.parent).toBe(parent);
  expect(docOf(record, path)).toEqual(done);
  expect(recordPhaseOf(record, "alpha", "2")).toEqual({ ...phases[1], tasks: [...phases[1]!.tasks, task({ id: "2.2", text: "Keep these words" })] });
  expect(docOf(record, "specs/alpha/spec.json")).toMatchObject({ planVersion: 2 });
});

test("preview and apply never drain a held tick, and refuse only when it overlaps", async () => {
  const { record, runner, onOrigin } = revisionFixture(tree);
  const changes = fakeChanges(record);
  const read = fakeRecordReadPort(record);
  let phase = "1", sends = 0;
  const waiting = () => [{ command: "tick", args: { spec: "alpha", phase, task: phase + ".1" },
    marker: "held", id: 1, madeAt: 0, held: true, commonDir: "other" }];
  const deps = joinDeps({ runner, seams: { recordPorts: () => ({ port: record, history: historyOf(record), read: { ...read, unsent: waiting },
    changes: { ...changes, letLeave: async () => { sends++; return waiting(); } } }) } });
  const preview = await planCommand(tree.root, ["revise", "alpha", "--file", tree.write("review.json",
    JSON.stringify({ planVersion: 1, changes: [addition] }))], deps);
  expect(sends).toBe(0);
  expect(onOrigin.asked).toBe(0);
  const file = tree.write("preview.json", preview);
  const apply = () => planCommand(tree.root, ["revise", "alpha", "--file", file, "--apply"], deps);
  const before = record.tip;
  phase = "2";
  expect(await apply()).toContain("Pending");
  expect(record.tip).toBe(before);
  phase = "1";
  expect(await apply()).toMatch(/^plan: revision confirmed/);
  expect(sends).toBe(0);
});

test("a lost reply and a later identical addition have distinct accepting commits", async () => {
  const { run, record } = revisionFixture(tree);
  const preview = async (planVersion: number) => JSON.parse(await run("revise", "alpha", "--file",
    tree.write("draft.json", JSON.stringify({ planVersion, changes: [addition] }))));
  const apply = (value: object) => run("revise", "alpha", "--file", tree.write("review.json", JSON.stringify(value)), "--apply");
  const first = await preview(1);
  record.nextPush = "lost";
  await apply(first);
  const accepted = record.tip;
  const second = await preview(2);
  expect(await apply(second)).toMatch(/^plan: revision confirmed/);
  const later = record.tip;
  expect(later).not.toBe(accepted);
  const retry = { ...first, summary: ["translated"], draft: { changes: [addition], planVersion: 1 } };
  expect(await apply(retry)).toBe("plan: revision confirmed at " + accepted);
  expect(record.tip).toBe(later);
  expect(recordPhaseOf(record, "alpha", "2")).toMatchObject({ tasks: [
    { id: "2.1" }, { id: "2.2", text: "Keep these words" }, { id: "2.3", text: "Keep these words" },
  ] });
});

test.each(["claim first", "revision first"])("%s at the publication boundary", async order => {
  using home = hubFolder();
  const fixture = revisionFixture(tree);
  const { claims, record, race, run } = fixture;
  const deps = joinDeps(fixture);
  const selected = readPlansAt(tree.root, deps, new Date()).joined("alpha");
  const hub = home.open();
  const take = () => takeOnRemote({ hub, project: "other", remote: claims, pid: process.pid, now: Date.now },
    { holder: { host: "peer", user: "worker" }, claim: claim({ spec: "alpha", phase: "2", sessionId: "peer" }) });
  const preview = await run("revise", "alpha", "--file", tree.write("draft.json", JSON.stringify({ planVersion: 1, changes: [addition] })));
  const before = record.tip;
  if (order === "claim first") race.beforePush = () => { expect(take().kind).toBe("taken"); };
  else race.interrupt = true;
  const answer = await run("revise", "alpha", "--file", tree.write("preview.json", preview), "--apply");
  if (order === "claim first") {
    expect(record.tip).toBe(before);
    expect(answer).toContain("assigned");
  } else {
    expect(answer).toMatch(/^plan: revision confirmed/);
    expect(claims.refs.size).toBe(1);
    expect(take()).toMatchObject({ kind: "taken" });
    const hold = (phase: string) => startHold(tree.root, deps, { spec: "alpha", phase, claim: "new", selected });
    expect(hold("1")).toBeUndefined();
    expect(hold("2")?.reason).toContain("changed");
  }
  expect([...claims.refs.values()].map(c => c.claim.sessionId)).toEqual(["peer"]);
});

test("a release hold active at preview cannot authorize edits to the frozen work", async () => {
  const { run, record } = revisionFixture(tree);
  const path = "specs/alpha/spec.json";
  const tip = seedRecord(record, { [path]: specDoc({ name: "alpha", phases: ["1", "2"], release: releaseRequest() }) });
  const output = await run("revise", "alpha", "--file", tree.write("review.json", JSON.stringify({ planVersion: 1, changes: [addition] })));
  expect(output).toContain("waits for the release");
  expect(record.tip).toBe(tip);
});

test.each(["incoming", "approval", "guidance"])("a changed %s invalidates only the reviewed correction", async kind => {
  const { record, run } = revisionFixture(tree);
  const preview = await run("revise", "alpha", "--file", tree.write("request.json", JSON.stringify({ planVersion: 1, changes: [addition] })));
  if (kind === "incoming") seedRecord(record, joinedDocs("other", [phaseDoc({ needsMerged: ["alpha#2"] })]));
  if (kind === "approval") seedRecord(record, { "specs/alpha/questions/q1.json": questionDoc({ about: "alpha#2" }) });
  if (kind === "guidance") tree.write("docs/specs/alpha/phases/phase-2.md", "# Reconsider the proposal\n");
  const before = record.tip;
  const answer = await run("revise", "alpha", "--file", tree.write("reviewed.json", preview), "--apply");
  expect(answer).toContain("changed");
  expect(record.tip).toBe(before);
});

test("a hook rejecting the atomic board revision explains the denial without retrying", async () => {
  const { run, runner, record, claims } = revisionFixture(tree);
  const before = record.tip, git = runner.run;
  let pushes = 0;
  runner.run = (argv, opts) => {
    if (!argv.includes("--atomic")) return git(argv, opts);
    pushes++;
    const rows = argv.slice(argv.indexOf("origin") + 1).map(pair => "!\t" + pair + "\t[remote rejected] (pre-receive hook declined)");
    return { code: 1, stdout: ["To origin", ...rows, "Done"].join("\n"), stderr: "remote: protected board" };
  };
  const preview = await run("revise", "alpha", "--file", tree.write("change.json", JSON.stringify({ planVersion: 1, changes: [addition] })));
  expect(await run("revise", "alpha", "--file", tree.write("preview.json", preview), "--apply")).toContain("protected board");
  expect([pushes, record.tip, claims.refs.size]).toEqual([1, before, 0]);
});
