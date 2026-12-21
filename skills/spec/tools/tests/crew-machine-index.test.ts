import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, renameSync, unlinkSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { machineIndex, registerMachine, retireMachineMember } from "../crew/machine-index";
import { reserveOnMachine } from "../crew/managed-run-capacity";
import { newRunFile, withLaunched } from "../crew/run-state";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { capacityRoster } from "../sessions/capacity-roster";
import { legacyClaudeRef } from "../sessions/own";
import { capacityFixture } from "./crew-capacity-fixture";
import { fixture, offer, world } from "./crew-tick-fixture";
import { commonRunner, enrolled } from "./machine-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-enrollment-"); });
afterEach(() => tree.cleanup());

test("loss of the machine token after a successful refresh prevents the reservation write", async () => {
  const dir = realpathSync(tree.root);
  const lock = join(dir, "crew-capacity.lock");
  const { ctx } = fixture(tree, world());
  const result = await reserveOnMachine(dir, {
    ...ctx, controlCurrent() { writeFileSync(lock, "replacement"); return true; },
  }, offer("alpha").request);
  expect(result.ok).toBeFalse();
  expect(readFileSync(lock, "utf8")).toBe("replacement");
  expect(existsSync(join(dir, "spec-board/crew/reservations.json"))).toBeFalse();
});

test("registration requires migration evidence and never splits a repository across machine roots", () => {
  const directory = realpathSync(tree.root);
  const repository = join(directory, "repo");
  const other = join(directory, "second");
  mkdirSync(repository);
  mkdirSync(other);
  const scope = { machine: "mac", configured: [LOCAL_CODEX], repositories: [repository] };
  expect(registerMachine(directory, { scope, runner: commonRunner, verify: () => undefined }).ok).toBeFalse();
  expect(machineIndex(directory)).toBeUndefined();
  const migration = { scope, runner: commonRunner, verify: () => "drained" as const };
  expect(registerMachine(directory, migration).ok).toBeTrue();
  expect(registerMachine(other, migration).ok).toBeFalse();
  const file = join(directory, "crew-members.json");
  unlinkSync(file);
  expect(machineIndex(directory)).toBeUndefined();
  expect(registerMachine(directory, migration).ok).toBeFalse();
});

test("a replacement participant, truncated manifest and removal of undrained members all hold", () => {
  const directory = realpathSync(tree.root);
  const a = join(directory, "a");
  const b = join(directory, "b");
  mkdirSync(a);
  mkdirSync(b);
  const first = enrolled(directory, [b, a]);
  expect(enrolled(directory, [a, b])).toEqual(first);
  const scope = { ...first, repositories: [a] };
  expect(registerMachine(directory, { scope, runner: commonRunner, verify: () => "reconciled" }).ok).toBeFalse();
  renameSync(b, b + "-moved");
  mkdirSync(b);
  expect(machineIndex(directory)).toBeUndefined();
  renameSync(b, b + "-new");
  renameSync(b + "-moved", b);
  expect(machineIndex(directory)).toEqual(first);
  writeFileSync(join(directory, "crew-members.json"), "{}");
  expect(machineIndex(directory)).toBeUndefined();
});

test("a partial agent list cannot make the machine appear idle", () => {
  expect(capacityRoster("[{}]").ok).toBeFalse();
  expect(capacityRoster("[]")).toEqual({ ok: true, value: [] });
});

test("the registry reconciles a run receipt, roster and qualified reservation only for one exact job", async () => {
  const f = capacityFixture(tree);
  const title = "beta execute 1";
  const session = legacyClaudeRef("full-session");
  const agent = { sessionId: session.id, kind: "background", state: "unknown", cwd: f.other, name: title, id: "short" };
  f.state.roster = JSON.stringify([agent]);
  const path = "other/.git/spec-board/crew/";
  const run = newRunFile({ spec: "beta", runner: "anton", overseer: "prior", started: "then", caps: { workers: 2, babysitters: 1 } });
  tree.write(path + "run-beta.md", withLaunched(run, [{ id: agent.id, title, at: "then" }]));
  tree.write(path + "briefs/beta#1.md", "original brief");
  const reservation = { ...offer("beta").request, cwd: f.other, repository: f.foreign, run: "beta",
    generation: "prior", launchKey: "original", slot: 1, source: session.source };
  tree.write(path + "reservations.json", JSON.stringify({ schemaVersion: 1, workers: [
    { state: "outcome-unknown", reservation, session },
  ] }));
  expect(await f.read()).toMatchObject({ ok: true, value: { legacy: [], otherRepositoryReservations: [reservation] } });
  f.state.roster = JSON.stringify([{ ...agent, name: "beta execute 2" }]);
  expect((await f.read()).ok).toBeFalse();
  f.state.roster = "[]";
  expect((await f.read()).ok).toBeFalse();
  expect(f.attempts).toEqual([]);
});

test("restoring a valid older index cannot hide members added under the same lease", () => {
  const root = realpathSync(tree.root);
  enrolled(root, [root]);
  const file = join(root, "crew-members.json");
  const before = readFileSync(file);
  const foreign = join(root, "new");
  mkdirSync(foreign);
  expect(enrolled(root, [foreign]).repositories).toHaveLength(2);
  writeFileSync(file, before);
  expect(machineIndex(root)).toBeUndefined();
});

test("retirement restores the exact predecessor and leaves every other binding intact", async () => {
  const directory = realpathSync(tree.root);
  const other = join(directory, "other");
  const local = join(directory, "local");
  mkdirSync(other);
  mkdirSync(local);
  const baseline = enrolled(directory, [other], [LOCAL_CODEX]);
  const bytes = () => ["crew-members.json", "crew-members.json.current", "other/spec-board/crew-machine.json"]
    .map(path => readFileSync(join(directory, path), "utf8"));
  const before = bytes();
  const installed = enrolled(directory, [local], [LOCAL_CODEX]);
  const retire = (drain: boolean) => retireMachineMember(installed, baseline, local, async commit => drain && commit());
  expect(await retire(false)).toBeFalse();
  expect(machineIndex(directory)).toEqual(installed);
  expect(await retire(true)).toBeTrue();
  expect(bytes()).toEqual(before);
  expect(existsSync(join(local, "spec-board/crew-machine.json"))).toBeFalse();
  expect(await retire(true)).toBeFalse();
  const third = join(directory, "third");
  mkdirSync(third);
  const changed = enrolled(directory, [local, third], [LOCAL_CODEX]);
  expect(await retire(true)).toBeFalse();
  expect(machineIndex(directory)).toEqual(changed);
});

test.each(["binding", "manifest"])("resume the exact machine enrollment interrupted after %s", step => {
  const dir = realpathSync(tree.root);
  const repos = ["first", "new"].map(name => join(dir, name));
  for (const repo of repos) mkdirSync(repo);
  const initial = enrolled(dir, [repos[0]!]);
  const source = `
    import { mock } from "bun:test";
    const path = ${JSON.stringify(join(import.meta.dir, "../claims/atomic-file.ts"))};
    const original = { ...await import(path) };
    mock.module(path, () => ({ ...original, changeIfUnchanged(file, before, next) {
      if (!file.endsWith("/crew-members.json")) return original.changeIfUnchanged(file, before, next);
      if (${JSON.stringify(step)} === "manifest" && !original.changeIfUnchanged(file, before, next)) process.exit(10);
      process.exit(42);
    }}));
    const { enrolled } = await import(${JSON.stringify(join(import.meta.dir, "machine-fixture.ts"))});
    enrolled(${JSON.stringify(dir)}, ${JSON.stringify(repos)});
  `;
  const child = Bun.spawnSync([process.execPath, "-e", source]);
  expect(child.exitCode, child.stderr.toString()).toBe(42);
  expect(existsSync(join(repos[1]!, "spec-board/crew-machine.json"))).toBeTrue();
  const recovered = enrolled(dir, repos);
  expect(recovered.epoch).toEqual(initial.epoch);
  expect(recovered.repositories).toEqual(repos.toSorted());
  expect(machineIndex(dir)).toEqual(recovered);
});
