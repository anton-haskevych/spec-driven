import { afterEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { admitBackground, runIdentity } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { pickupFor } from "../crew/pickup";
import { participant, readReservations } from "../crew/machine-participants";
import { updateBackground, type ReservationContext } from "../crew/reservations";
import { newRunFile } from "../crew/run-state";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { withWorkspaceLease } from "../workspaces/coordination";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

async function setup(short = false) {
  tree = createTree("crew-pickup-");
  const root = realpathSync(tree.root);
  const lane = join(root, "inventory");
  const other = join(root, "hosting");
  mkdirSync(lane);
  mkdirSync(other);
  const job = { ...agent("abcdef12", "working", "alpha execute 1"), cwd: lane, sessionId: "abcdef12-1234-4567-8912-123456789abc" };
  const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: short ? [] : [job] }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
  const file = unwrap(runFileStore(root, deps.runner));
  const caps = { workers: 4, babysitters: 1 };
  const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps });
  file.write(run);
  const identity = runIdentity(file, run, "mac")!;
  const reserve = (id: string) => admitBackground(file, deps, run, { kind: "execute", spec: "alpha", id });
  const first = unwrap(await reserve("1"));
  expect(await first.bind(lane)).toMatchObject({ ok: true });
  expect(await first.receipt(job.id!)).toBeTrue();
  short = false;
  unwrap(await reserve("2"));
  const rows = () => readReservations(identity.repository)!;
  const [one, two] = rows();
  if (!one || two?.state !== "starting") throw Error("expected second reservation");
  const ctx: ReservationContext = { ...identity, runner: deps.runner, projectDir: root, background: true, ordinary: true,
    refresh: async () => ({ ok: true, value: { ...identity, capsAfterUnreservedWork: caps, otherMachineWorkers: 0 } }) };
  const worker = { ...deps, env: { CLAUDE_CODE_SESSION_ID: job.sessionId } };
  const pickup = async (args: string[], act = async () => "ready") =>
    dispatchLegacy(lane, args, deps.runner, act, { refusal: "none", binding: pickupFor(lane, args, worker) });
  const bind = (cwd = other) => updateBackground(ctx, two, { state: "outcome-unknown", reservation: { ...two.reservation, cwd } });
  return { worker, deps, root, rows, one, two, job, lane, other, ctx, pickup, bind, reserve };
}

test("inventory can enter once during a sibling bind, while transitions and unverified commands stay out", async () => {
  const f = await setup();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const refresh = f.ctx.refresh;
  f.ctx.refresh = async verify => { entered.resolve(); await release.promise; return refresh(verify); };
  const pending = f.bind();
  try {
    await Promise.race([entered.promise, pending.then(() => { throw Error("bind never entered"); })]);
    for (const args of [["context", "execute alpha 1"], ["trees", "place", "alpha", "1"], ["join", "alpha"], ["claim", "take", "alpha", "1"]])
      expect(await f.pickup(args)).toBe("ready");
    let calls = 0;
    await expect(f.pickup(["context", "execute", "alpha", "1"], async () => { calls++; throw Error("after entry"); })).rejects.toThrow("after entry");
    expect(calls).toBe(1);
    await expect(f.pickup(["claim", "take", "alpha", "2"])).rejects.toThrow("writer protection");
    f.job.sessionId += "x";
    await expect(f.pickup(["context", "execute alpha 1"])).rejects.toThrow();
  } finally { release.resolve(); await pending; }
  expect((await pending).ok).toBeTrue();
  expect(f.rows()).toEqual([f.one, { state: "outcome-unknown", reservation: { ...f.two.reservation, cwd: f.other } }]);
});

test("a verified pickup excludes writer transitions and competing binds but lets an independent launch finish", async () => {
  const f = await setup();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<string>();
  const pending = f.pickup(["claim", "take", "alpha", "1"], () => { entered.resolve(); return release.promise; });
  try {
    await Promise.race([entered.promise, pending]);
    expect((await withWorkspaceLease(f.root, f.deps.runner, async () => ({ ok: true, value: true }))).ok).toBeFalse();
    expect((await f.bind(f.lane)).ok).toBeFalse();
    expect(f.rows()).toEqual([f.one, f.two]);
    expect((await f.bind()).ok).toBeTrue();
    const third = unwrap(await f.reserve("3"));
    const path = join(f.root, "third");
    mkdirSync(path);
    expect(await third.bind(path)).toMatchObject({ ok: true });
    expect(await third.receipt("abcdef34")).toBeTrue();
    expect(f.rows()[0]).toEqual(f.one);
    expect(f.rows()[2]).toMatchObject({ backgroundId: "abcdef34" });
  } finally { release.resolve("took"); await pending; }
});

test("a short receipt becomes a full job once a concurrent reservation writer finishes", async () => {
  const f = await setup(true);
  expect(f.rows()[0]).not.toHaveProperty("session");
  const pending = f.bind();
  let entries = 0;
  const taken = await f.pickup(["claim", "take", "alpha", "1"], async () => {
    entries++;
    const slot = await startIndependent(f.lane, f.worker, "alpha", "1", true);
    return slot.ok ? "ready" : slot.reason;
  });
  expect((await pending).ok).toBeTrue();
  expect(taken).toBe("ready");
  expect(entries).toBe(1);
  expect(f.rows()[0]).toMatchObject({ session: { id: f.job.sessionId } });
});

test("a retake after claim removal retains its independent reservation alongside other rows", async () => {
  const f = await setup();
  const actor = { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: "retaker" } };
  const take = () => startIndependent(f.root, actor, "direct", "1", true);
  unwrap(await take());
  const before = f.rows();
  expect(unwrap(await take())).toBeUndefined();
  const claim = { spec: "direct", phase: "1", workspace: f.root, sessionId: "retaker", claimedAt: "now" };
  tree.write(".git/spec-board/claims/direct#1.json", JSON.stringify(claim));
  expect(await releaseIndependent(f.root, actor, "direct", ["1"])).toBeFalse();
  expect(f.rows()).toEqual(before);
});

test("a change of run generation after verification prevents entry", async () => {
  const f = await setup();
  const args = ["context", "execute alpha 1"];
  const pickup = pickupFor(f.lane, args, f.worker);
  const file = unwrap(runFileStore(f.root, f.deps.runner));
  file.write(file.read()!.replace("started: then", "started: later"));
  let entered = false;
  await expect(dispatchLegacy(f.lane, args, f.deps.runner, async () => {
    entered = true;
    return "wrong";
  }, { refusal: "none", binding: pickup })).rejects.toThrow("before dispatch");
  expect(entered).toBeFalse();
  expect(f.rows()).toEqual([f.one, f.two]);
});

test("an unresolved claim write holds inventory without disturbing a reservation", async () => {
  const f = await setup();
  const common = f.ctx.repository;
  mkdirSync(join(common, "spec-board/claims/alpha#1.json.lock"), { recursive: true });
  expect(participant(common, false)).toBeUndefined();
  expect(f.rows()).toEqual([f.one, f.two]);
});

test("an ambiguous legacy marker cannot admit a bind or be removed by it", async () => {
  const f = await setup();
  const file = tree.write(".git/spec-board/workspace.legacy-other", "unknown");
  expect((await f.bind()).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe("unknown");
  expect(f.rows()).toEqual([f.one, f.two]);
});
