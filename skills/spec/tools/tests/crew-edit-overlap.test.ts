import { enclosingWriter } from "../workspaces/admission";
import { withCrewLease } from "../workspaces/coordination";
import { launchScope } from "../crew/pickup-scope";
import { startIndependent } from "../crew/independent";
import { specStatusCommand } from "../commands/spec-status";
import { cardCommand } from "../commands/card";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, readFileSync, readdirSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { admitBackground, runIdentity } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { updateBackground } from "../crew/reservations";
import { newRunFile } from "../crew/run-state";
import { RECORD_LAYOUT } from "../record/layout";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { fieldWriteDeps, joinedCheckout, phaseDeps } from "./command-deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { recordPhaseOf, seedRecord } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc } from "./record-factories";
import { createTree, joinedFiles, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("edit-overlap-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(tree.root);
  const checkout = joinedCheckout(tree, [phaseDoc({ code: false }), phaseDoc({ id: "2" })]);
  const leads = [phaseDoc({ id: "14" }), phaseDoc({ id: "15", needs: ["alpha#1"] })];
  joinedFiles(tree, leads, "leads");
  seedRecord(checkout.record, joinedDocs("leads", leads, { layout: RECORD_LAYOUT }));
  const crm = "dependency-currency";
  joinedFiles(tree, [phaseDoc()], crm);
  seedRecord(checkout.record, { ...joinedDocs(crm, [phaseDoc()], { layout: RECORD_LAYOUT }),
    "cards/4/c420.json": cardDoc({ id: "c420", coveredBy: [crm] }) });
  checkout.record.fetchTip();
  const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
  const store = unwrap(runFileStore(root, deps.runner));
  const caps = { workers: 2, babysitters: 1 };
  const text = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps });
  store.write(text);
  const identity = runIdentity(store, text, "mac")!;
  const reserve = (id = "14") => admitBackground(store, deps, text, { kind: "execute", spec: "leads", id });
  const args = ["set", "--needs", "1", "alpha", "2"];
  const edit = () => dispatchLegacy(root, ["phase", ...args], deps.runner,
    async () => phaseCommand(root, args, undefined, phaseDeps({ ...checkout, env: {}, runner: deps.runner })), { refusal: "none", ports: checkout });
  const rows = () => readReservations(identity.repository);
  const lane = join(root, "lane");
  mkdirSync(lane);
  const write = (kind: string) => {
    const args = kind === "status" ? ["spec-status", crm, "done"]
      : kind === "progress" ? ["phase", "tick", "alpha", "1", "1.1", "--evidence", "2026-12-18 published board status"] : ["card", "close", "c420", "shipped"];
    const opts = { ...checkout, env: {}, runner: deps.runner };
    return dispatchLegacy(root, args, deps.runner, async () => {
      if (kind === "status") return specStatusCommand(root, args.slice(1), deps.runner, fieldWriteDeps(opts));
      if (kind === "progress") return phaseCommand(root, args.slice(1), undefined, phaseDeps(opts));
      return cardCommand(root, args.slice(1), phaseDeps(opts));
    }, { refusal: "none", ports: checkout });
  };
  return { root, deps, caps, identity, reserve, edit, write, rows, lane, record: checkout.record };
}

test("a paused dependency edit allows unrelated admission, cancellation, bind and receipt", async () => {
  const f = fixture();
  const paused = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.record.racerBeforeNextPush = () => { f.record.landFromAnotherMachine([]); };
  f.record.retryPause = async () => { paused.resolve(); await release.promise; };
  const editing = f.edit();
  try {
    await Promise.race([paused.promise, editing.then(text => { throw Error(text); })]);
    expect((await f.reserve("15")).ok).toBeFalse();
    const first = unwrap(await f.reserve());
    expect(await first.cancel()).toMatchObject({ ok: true });
    expect(f.rows()).toEqual([]);
    const next = unwrap(await f.reserve());
    expect(await next.bind(f.root)).toMatchObject({ ok: false });
    expect(await next.bind(f.lane)).toMatchObject({ ok: true });
    expect(await next.receipt("job")).toBeTrue();
    expect(f.rows()).toMatchObject([{ backgroundId: "job" }]);
  } finally { release.resolve(); await editing; }
  expect(recordPhaseOf(f.record, "alpha", "2")).toMatchObject({ needs: ["1"] });
});

test("a dependency edit lands while the unrelated launch holds the reservation transaction", async () => {
  const f = fixture();
  unwrap(await f.reserve());
  const row = f.rows()?.[0];
  if (row?.state !== "starting") throw Error("reservation missing");
  const paused = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const binding = updateBackground({ ...f.identity, runner: f.deps.runner, projectDir: f.root, background: true, ordinary: true,
    refresh: async () => {
      paused.resolve();
      await release.promise;
      return { ok: true, value: { ...f.identity, capsAfterUnreservedWork: f.caps, otherMachineWorkers: 0 } };
    } }, row, { state: "outcome-unknown", reservation: { ...row.reservation, cwd: f.lane } });
  try {
    await Promise.race([paused.promise, binding.then(() => { throw Error("no bind"); })]);
    expect(await f.edit()).toContain("plan v2");
    expect(recordPhaseOf(f.record, "alpha", "2")).toMatchObject({ needs: ["1"] });
  } finally { release.resolve(); await binding; }
  expect((await binding).ok).toBeTrue();
});

test.each(["status", "progress", "card"])("an unrelated %s writer can finish before a launch transaction resumes", async kind => {
  const f = fixture();
  const paused = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const pending = withCrewLease(f.root, f.deps.runner, async verify => {
    paused.resolve();
    await resume.promise;
    return verify();
  }, launchScope(f.identity.repository, { kind: "execute", spec: "leads", id: "14" }, f.lane));
  try {
    await paused.promise;
    const result = await f.write(kind);
    expect(result).not.toContain("refused");
    if (kind === "progress") expect(recordPhaseOf(f.record, "alpha", "1")).toMatchObject({ tasks: [{ done: true }] });
    else expect(result).toContain(kind === "status" ? "dependency-currency is done" : "c420");
  } finally { resume.resolve(); await pending; }
  expect((await pending).ok).toBeTrue();
});

test("a paused CRM status publication permits another spec to reserve independently", async () => {
  const f = fixture();
  const paused = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  f.record.racerBeforeNextPush = () => { f.record.landFromAnotherMachine([]); };
  f.record.retryPause = async () => { paused.resolve(); await resume.promise; };
  const writing = f.write("status");
  try {
    await Promise.race([paused.promise, writing.then(text => { throw Error(text); })]);
    const started = await startIndependent(f.root, f.deps, "leads", "14", false);
    expect(started.ok).toBeTrue();
    expect(await unwrap(started)?.cancel()).toBeTrue();
    expect(f.rows()).toEqual([]);
  } finally { resume.resolve(); await writing; }
  expect(await writing).toContain("dependency-currency is done");
});

test("two controller dispatchers yield competing markers before bounded admission", async () => {
  const f = fixture();
  const both = Promise.withResolvers<void>();
  let arrivals = 0;
  const enter = (id: string) => dispatchLegacy(f.root, ["crew", "tick", "--spec", id], f.deps.runner, async () => {
    if (++arrivals === 2) both.resolve();
    await both.promise;
    const result = await f.reserve(id);
    return result.ok ? "reserved" : result.reason;
  }, { refusal: "none" });
  expect(await Promise.all([enter("10"), enter("11")])).toEqual(["reserved", "reserved"]);
  expect(arrivals).toBe(2);
  expect(f.rows()).toHaveLength(2);
});

test("a waiting reservation releases both locks before another project needs capacity", async () => {
  const f = fixture();
  const held = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<string>();
  const writer = dispatchLegacy(f.root, ["record", "sync"], f.deps.runner, () => {
    held.resolve();
    return resume.promise;
  }, { refusal: "none" });
  await held.promise;
  let calls = 0;
  let checked = false;
  const launch = dispatchLegacy(f.root, ["crew", "tick"], f.deps.runner, async () => {
    calls++;
    const writer = enclosingWriter.getStore()!;
    return enclosingWriter.run({
      ...writer,
      suspend: observe => writer.suspend(async () => {
        expect(existsSync(join(f.root, "machine/crew-capacity-fifo.lock"))).toBeFalse();
        expect(readdirSync(join(f.root, ".git/spec-board")).filter(n => n.startsWith("workspace.legacy-"))).toHaveLength(1);
        checked = true;
        resume.resolve("written");
        return observe();
      }),
    }, async () => (await f.reserve()).ok ? "reserved" : "refused");
  }, { refusal: "none" });
  try { await launch; }
  finally { resume.resolve("written"); await writer; }
  expect(checked).toBeTrue();
  expect(await launch).toBe("reserved");
  expect(calls).toBe(1);
});

test("an unknown publisher stays intact and a failure after entry cannot replay a write", async () => {
  const f = fixture();
  const path = tree.write(".git/spec-board/workspace.lock", "publish-uncertain");
  let calls = 0;
  const run = () => dispatchLegacy(f.root, ["spec-status", "dependency-currency", "done"], f.deps.runner, async () => {
    calls++;
    throw Error("workspace lease held after remote write");
  }, { refusal: "none" });
  await expect(run()).rejects.toThrow("spec-status dependency-currency");
  expect(calls).toBe(0);
  expect(readFileSync(path, "utf8")).toBe("publish-uncertain");
  unlinkSync(path);
  await expect(run()).rejects.toThrow("after remote write");
  expect(calls).toBe(1);
});

test.each(["trees prune --auto --wait --spec alpha", "crew tick --spec alpha", "crew continue --spec alpha --controller current"])(
  "%s permits only a different spec to reserve during its work", async command => {
    const args = command.split(" ");
    const f = fixture();
    const held = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<string>();
    const running = dispatchLegacy(f.root, args, f.deps.runner, async () => {
      held.resolve();
      return resume.promise;
    }, { refusal: "none" });
    try {
      await held.promise;
      const other = unwrap(await f.reserve());
      expect(await other.cancel()).toMatchObject({ ok: true });
      const same = launchScope(f.identity.repository, { kind: "execute", spec: "alpha", id: "2" });
      const result = await withCrewLease(f.root, f.deps.runner, async verify => verify(), same);
      expect(result.ok).toBeFalse();
      expect(f.rows()).toEqual([]);
    } finally {
      resume.resolve("done");
      await running;
    }
  });
