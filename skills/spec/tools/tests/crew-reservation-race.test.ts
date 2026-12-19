import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { managedTick } from "./support/crew/managed-tick";
import { participant } from "../crew/machine-participants";
import { reservationInstance } from "../crew/reservation-instance";
import { reservationOf } from "../crew/reservations-document";
import { crewTick } from "../commands/crew/tick";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { crewLaunch } from "../commands/crew/launch";
import { newRunFile } from "../crew/run-state";
import { fastCrewDeps } from "./crew-fake-deps";
import { fixture, offer, world } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-reservation-race-"); });
afterEach(() => tree.cleanup());

test.each(["execute", "babysit"] as const)("board and spec ticks race the same %s target with room to spare", async kind => {
  const job = offer("alpha", kind === "execute" ? "1" : "A", kind);
  const board = fixture(tree, world(job));
  const local = world(job);
  local.run.spec = "alpha";
  const spec = fixture(tree, local);
  const results = await Promise.all([board, spec].map(f => managedTick(f.input, f.ports)));
  expect(results.some(result => result.ok)).toBeTrue();
  await board.tick();
  await spec.tick();
  expect([...board.launched, ...spec.launched]).toHaveLength(1);
  expect(participant(board.ctx.repository)?.workers.map(reservationOf)).toEqual([...board.launched, ...spec.launched]);
});

test("a same-byte replacement during admission cannot authorize a sibling", async () => {
  const first = fixture(tree, world(offer("alpha")));
  await first.tick();
  const second = fixture(tree, world(offer("beta")));
  const original = second.ports.read;
  const file = join(first.ctx.repository, "spec-board/crew/reservations.json");
  const before = readFileSync(file, "utf8");
  second.ports.read = async (...args) => {
    const result = await original(...args);
    if (args[2]) {
      writeFileSync(file + ".new", before);
      renameSync(file + ".new", file);
    }
    return result;
  };
  expect((await second.tick()).map(r => r.state)).toEqual(["refused"]);
  expect(readFileSync(file, "utf8")).toBe(before);
  expect(second.launched).toBeEmpty();
});

test("a lost babysitter dispatch occupies its own cap across manual retries", async () => {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: "o1", runner: "anton", started: "then",
    caps: { workers: 2, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env: { CLAUDE_CODE_SESSION_ID: "o1" }, claude: [[["claude", "--bg"], { code: 1, stderr: "lost" }]] });
  const placed: string[] = [];
  const launch = (group: string) => crewLaunch(tree.root, ["babysit", "alpha", group, "hold"], deps, async () => {
    placed.push(group);
    return { ok: true, value: { kind: "found", path: join(tree.root, group), branch: "feat/alpha-pr-" + group } };
  });
  expect(await launch("A")).toContain("unconfirmed");
  expect(await launch("B")).toContain("crew capacity reached");
  expect(placed).toEqual(["A"]);
});

test("paused and rotated runs retain unknown jobs and independent per-run caps", async () => {
  const a = world(offer("alpha"), offer("gamma", "A", "babysit"));
  a.run.caps.workers = 1;
  const first = fixture(tree, a);
  first.ports.launch = async () => undefined;
  expect((await first.tick()).map(row => row.state)).toEqual(["outcome-unknown", "outcome-unknown"]);
  const held = () => participant(first.ctx.repository)?.workers ?? [];
  const before = held();
  const path = join(first.ctx.repository, "spec-board/crew/reservations.json");
  const version = reservationInstance(path, before[0]!);
  a.run.state = "paused";
  expect(await first.tick()).toEqual([]);
  const other = world(offer("beta"), offer("beta", "B", "babysit"));
  other.run.spec = "beta";
  const second = fixture(tree, other);
  expect((await second.tick()).map(row => row.state)).toEqual(["owned", "owned"]);
  expect(second.launched.map(r => r.slot)).toEqual([1, 1]);
  const next = world(offer("delta"), offer("omega", "B", "babysit"));
  next.run.caps.workers = 1;
  const restarted = fixture(tree, next);
  expect(await restarted.tick()).toEqual([]);
  restarted.input.expected.generation = restarted.capacity.generation = "successor";
  expect((await managedTick(restarted.input, restarted.ports)).ok).toBeFalse();
  expect(held().slice(0, 2)).toEqual(before);
  expect(reservationInstance(path, before[0]!)).toEqual(version);
  expect(held()).toHaveLength(4);
  expect(restarted.launched).toBeEmpty();
});

test("competing ticks re-read the sixth slot while its reply is outstanding and after reply loss", async () => {
  const other = join(tree.root, "other");
  mkdirSync(other);
  const a = fixture(tree, world(offer("alpha")));
  const b = fixture(tree, world(offer("beta")), other);
  const entered = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<void>();
  for (const [current, peer] of [[a, b], [b, a]] as const) {
    current.capacity.otherMachineWorkers = 5;
    const read = current.ports.read;
    current.ports.read = async (...args) => {
      const sample = await read(...args);
      const record = participant(peer.ctx.repository);
      if (!record || !sample.ok) throw Error("missing participant");
      sample.value.otherRepositoryReservations = record.workers.map(reservationOf);
      return sample;
    };
  }
  a.ports.launch = async reservation => {
    a.launched.push(reservation);
    entered.resolve();
    await reply.promise;
    return undefined;
  };
  const pending = a.tick();
  try {
    await Promise.race([entered.promise, pending.then(() => { throw Error("missing launch"); })]);
    expect(await b.tick()).toEqual([]);
  } finally { reply.resolve(); }
  expect((await pending).map(row => row.state)).toEqual(["outcome-unknown"]);
  expect(await b.tick()).toEqual([]);
  expect([...a.launched, ...b.launched]).toHaveLength(1);
  expect(participant(a.ctx.repository)?.workers).toMatchObject([{ state: "outcome-unknown" }]);
});

test("the background babysitter holds on a mismatched close and releases only the assigned checkout", async () => {
  const path = tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: OWN, runner: "anton", started: "then",
    caps: { workers: 1, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env, claude: [[["claude", "--bg"], { stdout: "backgrounded · j1 · alpha babysit A" }]] });
  const cwd = join(tree.root, "review");
  const place = async () => ({ ok: true as const, value: { kind: "found" as const, path: cwd, branch: "feat/alpha-pr-a" } });
  const launch = (id: string) => crewLaunch(tree.root, ["babysit", "alpha", id, "hold"], deps, place);
  expect(await launch("A")).toContain("Launched:");
  expect(await launch("B")).toContain("crew capacity reached");
  const job = agent("j1", "done", "alpha babysit A");
  const { fake } = tickPorts({}, [job], { j1: { kind: "ok", report: "Done" } });
  const before = readFileSync(path, "utf8");
  expect(await crewTick(tree.root, ["--no-launch"], deps, fake)).toContain("Preserve the reservation");
  expect(readFileSync(path, "utf8")).toBe(before);
  job.cwd = cwd;
  expect(await crewTick(tree.root, ["--no-launch"], deps, fake)).toContain("1 closed out");
  expect(participant(realpathSync(join(tree.root, ".git")))?.workers).toEqual([]);
});
