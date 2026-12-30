import { read } from "../hub/open";
import { isLeftToSend } from "../record/unsent";
import { expect, test } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { recordCommand } from "../commands/record";
import { crewId } from "../runtime/identity";
import { planning } from "../plan/intents";
import { tickPlan } from "../plan/ops/tick";
import { changesAt } from "../record/changes-here";
import { stepTo, storedTip, storeStep } from "../record/confirmed";
import { sessionDocPath } from "../sessions/session-doc";
import { sendGroup, type SendPorts } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { joinedCheckout, phaseDeps, recordDeps } from "./command-deps";
import { seedRecord, commitLog, docOf, fakeRecordReadPort, historyOf, recordPhaseOf } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { questionDocPath, specDocPath } from "../plan/kinds";
import { joinedDocs, phaseDoc, task, questionDoc } from "./record-factories";
import { claimant, otherCodexSource } from "./runtime-claim-factories";
import { createTree } from "./tree";

const actor = { ref: claimant, host: "Mac" };
const facts = { ...actor, who: "anton", host: "MAC", tree: "alpha" };
const tick = (id: string) => ({ spec: "alpha", phase: "1", task: id, at: "2026-12-25T10:00:00Z", actor, session: claimant.id,
  tree: "alpha", unpushed: true, evidence: "a".repeat(40) + " on origin/feat/alpha" });
const other = { ...actor, ref: { ...claimant, source: otherCodexSource } };

function computer() {
  const home = hubFolder(), hub = home.open(), project = "crm", tree = createTree();
  const checkout = joinedCheckout(tree, [phaseDoc({ tasks: ["1.1", "1.2", "1.3"].map((id) => task({ id })) }), phaseDoc({ id: "2" })]);
  const { record } = checkout, history = () => historyOf(record);
  const changes = changesAt({ project, commonDir: "/author", on: (work) => work(hub), isThere: () => false, pause: async () => {}, start: () => {} });
  const waiting = () => valueOf(changes.waiting());
  const refresh = () => {
    const step = valueOf(stepTo(history(), project, valueOf(storedTip(hub, project)), record.tip!, true, new Set(waiting().map(({ marker }) => marker))));
    if (typeof step !== "string") valueOf(storeStep(hub, project, step));
  };
  refresh();
  const brought: string[] = [], stamps: string[] = [];
  const ports: SendPorts = { ...sendPlanning, hub, project, record, history, now: Date.now, refresh: async () => void refresh(), bringOlder: async () => new Map(),
    bring(change) {
      brought.push(change.marker);
      return change.marker === "hold" ? { kind: "waits", reason: "release" } : { kind: "pushed" };
    },
    stamp(change, view, ops) { stamps.push(change.marker); return sendPlanning.stamp!(change, view, ops); } };
  const remote = fakeRecordReadPort(record);
  const source = { ...remote, shared: () => ({ ...remote.shared()!, unsent: waiting() }), unsent: waiting };
  const deps = phaseDeps({ runner: checkout.runner, env: {}, seams: { recordPorts: () => ({ port: record, read: source, changes }) } });
  const edit = (...args: string[]) => phaseCommand(tree.root, args, deps);
  return { checkout, tree, hub, record, deps, refresh, waiting, changes, brought, stamps, ports, edit, send: () => sendGroup(ports),
    queue(marker: string, args: object, author = JSON.stringify({ actor, facts }), command = "tick") {
      home.raw((db) => db.run("INSERT INTO unsent (project,common_dir,kind,args,actor,made_at,marker) VALUES (?, '/author', ?, ?, ?, ?, ?)",
        [project, command, JSON.stringify(args), author, Date.now(), marker]));
    },
    [Symbol.dispose]() { tree.cleanup(); home[Symbol.dispose](); } };
}

test("a watched plan cannot admit contradictory saved evidence", () => {
  using mac = computer();
  const args = tick("1.1");
  for (const wrong of [{ actor: other, facts: { ...facts, ...other } }, { actor, facts: { ...facts, host: "away" } },
    { actor, facts, args: { ...args, session: "wrong" } }, { actor, facts, args: { ...args, extra: 1 } }]) {
    expect(mac.changes.save({ command: "tick", args, ...wrong }, tickPlan(args), planning).kind).toBe("refused");
  }
  expect(mac.waiting()).toEqual([]);
});

test("neither a waiting path nor a fresh send can bring or stamp a conflicting tick", async () => {
  using mac = computer();
  mac.queue("hold", tick("1.1"));
  mac.queue("waiting", { ...tick("1.2"), actor: other });
  mac.queue("extension", { ...tick("1.3"), extra: true });
  mac.queue("wrong-stamp", { ...tick("2.1"), phase: "2" }, JSON.stringify({ actor, facts: { ...facts, host: "away" } }));
  mac.queue("missing-commit", { ...tick("2.1"), phase: "2", evidence: "oops" });
  const before = mac.record.tip;
  await mac.send();
  expect([mac.brought, mac.stamps, mac.record.tip]).toEqual([["hold"], ["hold"], before]);
  expect(mac.waiting().map(({ marker, held }) => [marker, held])).toEqual([["hold", true]]);
  expect(valueOf(mac.changes.displaced())).toHaveLength(4);
});

test("a damaged author cannot redirect a drop to the next row or replace its marker", async () => {
  using mac = computer();
  const raw = JSON.stringify({ actor, facts, id: 2, marker: "neighbor", command: "tick", args: {}, commonDir: "/other" });
  mac.queue("original", tick("1.1"), raw);
  mac.queue("neighbor", tick("1.2"));
  mac.queue("broken", tick("1.3"), "{");
  await mac.send();
  expect([mac.brought, mac.stamps]).toEqual([["neighbor"], ["neighbor"]]);
  expect(mac.waiting()).toEqual([]);
  expect(valueOf(mac.changes.displaced())).toMatchObject([{ marker: "original", author: raw }, { marker: "broken", author: "{" }]);
  expect(recordPhaseOf(mac.record, "alpha", "1")).toMatchObject({ tasks: [{ done: false }, { done: true, doneBy: claimant.id, doneBySession: actor }, { done: false }] });
  expect(docOf(mac.record, sessionDocPath(claimant))).toMatchObject({ ref: claimant, who: "anton", host: "MAC" });
  expect(commitLog(mac.record)[0]).toContain("Spec-Change: neighbor");
});

test("a successor reads two conflicts and corrects one task, even when the reply is lost", async () => {
  using mac = computer();
  const { record, changes, tree } = mac;
  const evidence = tick("1.1").evidence + " · " + "details ".repeat(40) + "last word";
  mac.queue("first", { ...tick("1.1"), evidence, actor: other });
  mac.queue("second", { ...tick("1.2"), session: "somebody" });
  await mac.send();
  const news = () => changes.notKept(crewId(claimant), () => new Set(), true);
  expect(news()).toEqual([expect.stringContaining("record status"), expect.stringContaining("record status")]);
  expect(news()).toEqual([]);
  const id = crypto.randomUUID();
  const deps = { runner: mac.checkout.runner, env: { CODEX_THREAD_ID: id },
    seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes }) } };
  const status = () => recordCommand(tree.root, ["status"], recordDeps(deps));
  const text = await status();
  expect(text).toContain(evidence);
  expect(text).toContain("1.2");
  expect(text).not.toContain("hand-off note");
  const correct = () => phaseCommand(tree.root, ["tick", "alpha", "1", "1.1"], phaseDeps(deps));
  expect(await correct()).toContain("saved here");
  const marker = mac.waiting()[0]!.marker;
  record.nextPush = "lost";
  expect((await mac.send()).kind).toBe("problem");
  expect(valueOf(changes.displaced())).toHaveLength(2);
  await mac.send();
  expect(await correct()).toContain("already done");
  expect(mac.brought).toEqual([marker]);
  expect(commitLog(record).filter((line) => line.includes("Spec-Change: " + marker))).toHaveLength(1);
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ tasks: [{ doneBy: id }, { done: false }, { done: false }] });
  expect(valueOf(changes.displaced()).map(({ args }) => JSON.parse(args).task)).toEqual(["1.2"]);
});

test("a sender that cannot write the new spec retains the refused tick and sends unrelated work", async () => {
  using mac = computer();
  const { unpushed: _, ...proof } = tick("1.1");
  const evidence = "Account connected on Dec 25";
  mac.queue("before", { ...proof, evidence });
  mac.queue("other", { ...tick("1.1"), spec: "beta" });
  seedRecord(mac.record, { ...joinedDocs("alpha", [phaseDoc()], { layout: 99 }), ...joinedDocs("beta", [phaseDoc()], { layout: 4 }) });
  await mac.send();
  expect(recordPhaseOf(mac.record, "beta", "1")).toMatchObject({ tasks: [{ done: true }] });
  expect(recordPhaseOf(mac.record, "alpha", "1")).toMatchObject({ tasks: [{ done: false }] });
  expect(valueOf(mac.changes.displaced())[0]?.args).toContain(evidence);
});

test("a second sender keeps old proof for recovery when another computer changes the kind", async () => {
  for (const work of ["code", "setup"] as const) {
    using mac = computer();
    const { checkout, record, tree } = mac;
    const path = questionDocPath("alpha", "q1");
    const question = questionDoc({ about: "alpha#1:1.2", kind: "gate" });
    const tasks = [task(), task({ id: "1.2", gate: true, text: "Gate: Publish" })];
    const phase = phaseDoc({ code: work !== "code", tasks });
    seedRecord(record, { ...joinedDocs("alpha", [phase], { layout: 4 }), [path]: question,
      ...joinedDocs("beta", [phaseDoc()], { layout: 4 }) });
    const { unpushed: _, ...proof } = tick("1.1");
    const args = phase.code ? tick("1.1") : { ...proof, evidence: "Connected Dec 25" };
    mac.queue("before", args);
    mac.queue("other", { ...tick("1.1"), spec: "beta" });
    expect(await phaseCommand(tree.root, ["set", "alpha", "1", "--work", work], phaseDeps(checkout))).toContain("saved here");
    await mac.send();
    expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ work, tasks });
    expect(docOf(record, path)).toEqual(question);
    expect(recordPhaseOf(record, "beta", "1")).toMatchObject({ tasks: [{ done: true }] });
    const [kept] = valueOf(mac.changes.displaced());
    expect(kept?.args).toContain(args.evidence);
    expect(kept?.reason).toContain("commit");
  }
});

test("an older sender on the same hub leaves a kind change and dependent evidence together", async () => {
  using mac = computer();
  const { record, edit, ports } = mac;
  expect(await edit("set", "alpha", "1", "--work", "setup")).toContain("saved here");
  const before = record.tip;
  const evidence = "Configured 2026-12-25";
  expect(await edit("tick", "alpha", "1", "1.1", "--evidence", evidence)).toContain("saved here");
  expect(mac.waiting().map(change => change.command)).toEqual(["setWork", "tickWork"]);
  const { setWork: _set, tickWork: _tick, ...planners } = ports.planners;
  await sendGroup({ ...ports, planners });
  expect(mac.waiting()).toHaveLength(2);
  expect(valueOf(read(mac.hub, db => isLeftToSend(db, ports.project)))).toBe(true);
  expect(record.tip).toBe(before);
  await mac.send();
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ work: "setup", tasks: [{ done: true, evidence }, { done: false }, { done: false }] });
});

test("an intervening answer keeps a contradictory queued gate tick off the board", async () => {
  using mac = computer();
  const path = questionDocPath("alpha", "q1");
  const gate = task({ text: "Gate: Publish", gate: true });
  const question = questionDoc({ about: "alpha#1:1.1", kind: "gate", answer: { by: "Owner", at: "now", text: "Hold" } });
  const { unpushed: _, ...proof } = tick("1.1");
  const evidence = "Approved on Dec 24";
  mac.queue("before", { ...proof, evidence, approval: { by: "Owner", at: proof.at, text: evidence } });
  const before = seedRecord(mac.record, { ...joinedDocs("alpha", [phaseDoc({ tasks: [gate] })], { layout: 4 }), [path]: question });
  await mac.send();
  expect(docOf(mac.record, path)).toEqual(question);
  expect(mac.record.tip).toBe(before);
  expect(valueOf(mac.changes.displaced())[0]?.args).toContain(evidence);
});

test("an old sender cannot split before a kind edit or move evidence into code without protection", async () => {
  using mac = computer();
  const { ports, record, edit } = mac;
  const before = record.tip;
  expect(await edit("set", "alpha", "1", "--work", "setup")).toContain("saved here");
  expect(await edit("split", "alpha", "1", "Other account", "--items", "b:2")).toContain("saved here");
  expect(await edit("move", "alpha", "1.3", "--to", "2")).toContain("saved here");
  const { setWork: _set, splitPlaced: _split, moveWork: _move, ...planners } = ports.planners;
  await sendGroup({ ...ports, planners });
  expect(record.tip).toBe(before);
  expect(mac.waiting()).toHaveLength(3);
  await mac.send();
  expect(recordPhaseOf(record, "alpha", "1a")).toMatchObject({ work: "setup", code: false, tasks: [{ id: "1.2" }] });
  expect(docOf(record, specDocPath("alpha"))).toMatchObject({ layout: 7 });
  expect(mac.waiting()).toEqual([]);
});

test("a concurrent tick cannot change the item selected for an offline split", async () => {
  using mac = computer();
  expect(await mac.edit("split", "alpha", "1", "Part", "--items", "b:2")).toContain("saved here");
  const tasks = [task({ done: true, evidence: tick("1.1").evidence }), task({ id: "1.2" }), task({ id: "1.3" })];
  seedRecord(mac.record, joinedDocs("alpha", [phaseDoc({ tasks }), phaseDoc({ id: "2" })], { layout: 4 }));
  await mac.send();
  expect(recordPhaseOf(mac.record, "alpha", "1a")).toMatchObject({ tasks: [{ id: "1.2" }] });
});

test("moving setup into code preserves the displaced proof and the open task at its destination", async () => {
  using mac = computer();
  const { unpushed: _, ...proof } = tick("1.1");
  const evidence = "Account connected on Dec 25";
  const setup = phaseDoc({ work: "setup", code: false });
  seedRecord(mac.record, joinedDocs("alpha", [setup, phaseDoc({ id: "2" })], { layout: 4 }));
  mac.queue("before", { ...proof, evidence });
  expect(await phaseCommand(mac.tree.root, ["move", "alpha", "1.1", "--to", "2"], phaseDeps(mac.checkout))).toContain("saved here");
  await mac.send();
  expect(docOf(mac.record, specDocPath("alpha"))).toMatchObject({ layout: 7 });
  expect(recordPhaseOf(mac.record, "alpha", "2")).toMatchObject({ tasks: [{ id: "2.1" }, { id: "1.1", done: false }] });
  expect(valueOf(mac.changes.displaced())[0]?.args).toContain(evidence);
});

test("rejected work and release decisions survive a mixed queue and a second send", async () => {
  using mac = computer();
  const { unpushed: _, ...proof } = tick("1.1");
  const spec = "alpha", phase = "1", day = "2026-12-25";
  const edits = {
    tick: { ...proof, evidence: "Original account configured" },
    tickWork: { ...proof, task: "1.2", evidence: "Backup account configured" },
    field: { spec, key: "owner", expected: "Alex", value: "Sam" },
    "explicit-status": { spec, key: "status", expected: "active", value: "done" },
    deployed: { spec, phase, day },
    "confirm-release": { spec, phase, day, gate: "publish", pr: "9", merge: "c".repeat(40), coverage: "prior" },
  };
  for (const [command, args] of Object.entries(edits)) mac.queue(command, args, undefined, command);
  const current = phaseDoc({ work: "code", tasks: [task(), task({ id: "1.2" })] });
  const tip = seedRecord(mac.record, joinedDocs(spec, [current], { layout: 8, owner: "Rae", status: "paused" }));
  await mac.send();
  await mac.send();
  expect(mac.record.tip).toBe(tip);
  expect(mac.waiting()).toEqual([]);
  const kept = valueOf(mac.changes.displaced());
  expect(kept.map(row => [row.command, JSON.parse(row.args)])).toEqual(Object.entries(edits));
  const status = await recordCommand(mac.tree.root, ["status"], recordDeps(mac.deps));
  for (const row of kept) {
    expect(status).toContain(row.args);
    expect(status).toContain(row.reason);
  }
});

test("an old field completion cannot confirm a release, but an old reopen still restores coverage", async () => {
  using mac = computer();
  const spec = "alpha", key = "status";
  const seed = (status: string) => seedRecord(mac.record, joinedDocs(spec, [phaseDoc()], { layout: 8, status }));
  const before = seed("active");
  mac.queue("finish", { spec, key, expected: "active", value: "done" }, undefined, "field");
  await mac.send();
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()).toBeEmpty();
  expect(valueOf(mac.changes.displaced())).toMatchObject([{ command: "field", reason: expect.stringContaining("older completion") }]);
  const closed = seed("done");
  mac.queue("reopen", { spec, key, expected: "done", value: "active" }, undefined, "field");
  expect(await mac.send()).toEqual({ kind: "sent", count: 1 });
  expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(closed);
  expect(docOf(mac.record, specDocPath(spec))).toMatchObject({ status: "active" });
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ coveredBy: [spec] });
});

test("an older sender leaves gate evidence for a current sender at the same tip", async () => {
  using mac = computer();
  const merge = { number: 9, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] };
  const phase = phaseDoc({ work: "code", tasks: [task({ done: true })], merges: [merge] });
  const before = seedRecord(mac.record, joinedDocs("alpha", [phase], { layout: 7 }));
  mac.refresh();
  expect(await mac.edit("deployed", "alpha", "1", "--land", "--gate", "publish", "--pr", "9", "--merge", merge.mergedSha)).toContain("saved here");
  const { "confirm-release": _gate, ...planners } = mac.ports.planners;
  await sendGroup({ ...mac.ports, planners });
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()).toMatchObject([{ command: "confirm-release", held: true }]);
  expect(valueOf(read(mac.hub, db => isLeftToSend(db, mac.ports.project)))).toBeTrue();
  await mac.send();
  expect(mac.waiting()).toEqual([]);
  expect(recordPhaseOf(mac.record, "alpha", "1")).toEqual({ ...phase, merges: [{ ...merge, passedGate: "publish" }] });
  expect(docOf(mac.record, specDocPath("alpha"))).toMatchObject({ layout: 8 });
});

test("a current sender wakes up for each newly understood command at an unchanged tip", async () => {
  using mac = computer();
  const due = () => valueOf(read(mac.hub, db => isLeftToSend(db, mac.ports.project)));
  for (const command of ["addWork", "setWork", "tickWork", "splitWork", "moveWork", "cardWork", "explicit-status", "confirm-release", "future"]) {
    mac.queue(command, {}, undefined, command);
    await sendGroup({ ...mac.ports, planners: {} });
    expect(mac.waiting()).toMatchObject([{ command, held: true }]);
    expect(due(), command).toBe(command !== "future");
    mac.changes.giveUp(mac.waiting()[0]!.id);
  }
});
