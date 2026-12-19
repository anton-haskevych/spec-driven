import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import { admitBackground, runIdentity } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { updateBackground } from "../crew/reservations";
import { newRunFile } from "../crew/run-state";
import { RECORD_LAYOUT } from "../record/layout";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { recordPhaseOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { createTree, joinedFiles, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("edit-overlap-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(tree.root);
  const checkout = joinedCheckout(tree, [phaseDoc(), phaseDoc({ id: "2" })]);
  const leads = [phaseDoc({ id: "14" }), phaseDoc({ id: "15", needs: ["alpha#1"] })];
  joinedFiles(tree, leads, "leads");
  seedRecord(checkout.record, joinedDocs("leads", leads, { layout: RECORD_LAYOUT }));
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
    async () => phaseCommand(root, args, undefined, phaseDeps({ ...checkout, env: {}, runner: deps.runner })), undefined, checkout);
  const rows = () => readReservations(identity.repository);
  const lane = join(root, "lane");
  mkdirSync(lane);
  return { root, deps, caps, identity, reserve, edit, rows, lane, record: checkout.record };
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
    expect(await first.cancel()).toBeTrue();
    expect(f.rows()).toEqual([]);
    const next = unwrap(await f.reserve());
    expect(await next.bind(f.root)).toBeFalse();
    expect(await next.bind(f.lane)).toBeTrue();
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
