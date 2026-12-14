import { codexSession } from "../runtime/codex/decode";
import { nativeThread } from "./codex-fixture";
import { installedMachine } from "../runtime/codex/installed-machine";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { machineIndex, registerMachine } from "../crew/machine-index";
import { installedCrewRegistry } from "../runtime/codex/crew-registry";
import { phaseDocPath } from "../plan/kinds";
import { phaseDoc, task } from "./record-factories";
import { lease } from "./crew-registry-fixture";
import { offer, unwrap } from "./crew-tick-fixture";
import type { Fixture } from "./crew-joined-refill-git";
import { runtimeSession } from "./runtime-claim-factories";

export function setupMachine(f: Fixture, count: number) {
  const { repo, crew, generation } = f;
  const { cwd, native, runner, delegation } = crew.machine;
  const home = join(realpathSync.native(repo.root), "machine-" + generation);
  const directory = join(home, ".spec-driven", "crew");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const origin = realpathSync.native(repo.origin);
  expect(readFileSync(join(origin, "spec-driven-worker-trial"), "utf8")).toBe(generation);
  const other = realpathSync.native(repo.clone("engineering-" + generation).dir);
  function start(thread: string, turn: string, cwd: string) {
    const folder = join(home, ".codex/sessions/2026/12/13");
    mkdirSync(folder, { recursive: true });
    const rollout = join(folder, "rollout-test-" + thread + ".jsonl");
    const first = JSON.stringify({ type: "session_meta", payload: { source: "exec", id: thread, cwd } }) + "\n";
    const next = JSON.stringify({ type: "event_msg", payload: { type: "task_started", turn_id: turn } }) + "\n";
    writeFileSync(rollout, first + next);
    return { thread, turn, rollout, offset: Buffer.byteLength(first) };
  }
  const assignments = Array.from({ length: Math.min(count, 5) }, (_, i) => ({
    ...start("root-" + i, "turn-" + i, other), cwd: other, repository: join(other, ".git"), spec: "port", phase: String(i + 1),
  }));
  const observer = { thread: "overseer", cwd: realpathSync.native(repo.root) };
  const prior = count === 6 ? quietRepository(f, directory) : undefined;
  const census = { schema: 1, machine: native.holder.host, common: native.common, generation, spec: "alpha",
    configured: [LOCAL_CODEX], prior: prior?.index ?? "initial", installer: start(observer.thread, "turn", observer.cwd), assignments, observers: [observer] };
  const file = join(directory, "crew-census.json");
  const save = () => writeFileSync(file, JSON.stringify(census), { mode: 0o600 });
  save();
  const ref = { source: LOCAL_CODEX, id: "root-0" };
  const rows = [runtimeSession(ref, { cwd: other }), runtimeSession({ ...ref, id: "helper" }, { cwd: other, parent: ref }),
    runtimeSession({ ...ref, id: observer.thread }, { cwd: observer.cwd })];
  const reader = { source: LOCAL_CODEX, async read(observedAt: string) {
    return { coverage: [{ source: LOCAL_CODEX, state: "complete" as const }], sessions: [...f.snapshot.sessions, ...rows].map(row => ({ ...row, observedAt })) };
  } };
  crew.board.readers = [reader];
  const input = { cwd, native, runner, delegation, spec: "alpha", generation, origin, reader };
  return { directory, input, rows, file, census, save, prior };
}

function quietRepository(f: Fixture, directory: string) {
  const { native, runner } = f.crew.machine;
  const quiet = f.repo.clone("quiet-" + f.generation);
  const cwd = realpathSync.native(quiet.dir);
  const repository = join(cwd, ".git");
  const scope = { machine: native.holder.host, repositories: [repository], configured: [LOCAL_CODEX] };
  const index = unwrap(registerMachine(directory, { runner, scope, verify: () => "drained" }));
  const reservation = { ...offer("quiet").request, repository, run: "quiet", generation: "previous",
    launchKey: "pending", cwd, source: LOCAL_CODEX, machine: scope.machine, slot: 1 };
  const text = JSON.stringify({ schemaVersion: 1, workers: [{ state: "outcome-unknown", reservation }] });
  const path = ".git/spec-board/crew/reservations.json";
  quiet.write(path, text);
  return { index, assertHeld() { expect(readFileSync(join(cwd, path), "utf8")).toBe(text); } };
}

export function installedMachineChecks(setup: () => Fixture) {
  test("installed census identifies only idle direct helpers of an unloaded frozen observer", async () => {
    const f = setup();
    const { directory, input, census, rows } = setupMachine(f, 1);
    const { thread, cwd } = census.observers[0]!;
    const parent = rows.pop()!;
    expect(parent.ref.id).toBe(thread);
    const native = nativeThread("prior-review", cwd, thread);
    const decode = () => codexSession(native, native.thread.id, LOCAL_CODEX, "now");
    const helper = unwrap(decode());
    rows.push(helper);
    const machine = installedMachine(input, directory)!;
    const preview = () => machine.trial!.preview();
    await preview();
    native.thread.forkedFromId = null;
    rows.push(unwrap(codexSession({ thread: { ...native.thread, id: "review-two" } }, "review-two", LOCAL_CODEX, "now")));
    await preview();
    native.thread.forkedFromId = "other";
    expect(decode().ok).toBeFalse();
    const unknown = { ...parent.ref, id: "unknown" };
    for (const change of [
      { status: "busy" as const }, { attention: "input" as const }, { cwd: input.cwd }, { name: "alpha execute 1" },
      { continuation: unknown }, { parent: unknown }, { parent: undefined }, { parent: rows.at(-1)!.ref },
      { parent: { ...parent.ref, source: { ...LOCAL_CODEX, key: "foreign" } } },
    ]) {
      rows[rows.length - 2] = { ...helper, ...change };
      await expect(preview()).rejects.toThrow();
    }
    rows[rows.length - 2] = helper;
    await preview();
    expect(machineIndex(directory)).toBeUndefined();
    expect(f.socket.calls).toBeEmpty();
  }, 30000);

  test("installed census requires original native turns, exact participation and a selected request", async () => {
    const f = setup();
    const { input, directory, census, save, file, rows } = setupMachine(f, 1);
    const open = () => installedMachine(input, directory);
    const root = census.assignments[0]!;
    root.offset++;
    save();
    expect(open()).toBeUndefined();
    root.offset--;
    census.configured.push(LOCAL_CODEX);
    save();
    expect(open()).toBeUndefined();
    census.configured.pop();
    save();
    const machine = open()!;
    f.crew.machine = machine;
    const review = runtimeSession({ source: LOCAL_CODEX, id: "controller-review" }, { cwd: input.cwd, parent: input.native.own });
    rows.push(review);
    await machine.trial!.preview();
    review.name = "alpha execute 1";
    await expect(machine.trial!.preview()).rejects.toThrow();
    rows.pop();
    f.socket.state.request = "oversee-crew another";
    expect((await f.invoke()).ok).toBeFalse();
    expect(machineIndex(directory)).toBeUndefined();
    f.socket.state.request = "status alpha";
    expect((await f.invoke()).ok).toBeFalse();
    expect(existsSync(join(directory, "crew-members.json"))).toBeFalse();
    unlinkSync(file);
    expect(open()).toBeUndefined();
    expect(f.socket.calls).not.toContain("thread/start");
  }, 30_000);

  test.each(["clear", "pending", "changed", "claim", "floor"])("installed census reverses only a proven prelaunch refusal (%s)", async state => {
    const f = setup();
    const { input, directory } = setupMachine(f, 1);
    const machine = installedMachine(input, directory)!;
    f.crew.machine = machine;
    let enrolled = false;
    f.hooks.beforePush = () => {
      enrolled = !!machineIndex(directory);
      if (state === "claim") f.repo.write(".git/spec-board/native-claim-unresolved", "uncertain");
      if (state === "floor") replaceFloor(input.native.common);
      if (state === "pending") f.repo.write(".git/spec-board/interactive/request", "unresolved");
      if (state === "changed") writeFileSync(join(directory, "crew-census.json"), "{}");
    };
    expect((await f.invoke()).ok).toBeFalse();
    expect(enrolled).toBeTrue();
    expect(f.socket.frames).toBeEmpty();
    expect(existsSync(f.run)).toBeFalse();
    if (state !== "clear") {
      expect(machineIndex(directory)?.repositories).toEqual([input.native.common]);
      expect(await machine.retire?.()).toBeFalse();
      return;
    }
    expect(machineIndex(directory)).toBeUndefined();
    expect(existsSync(join(input.native.common, "spec-board/crew-machine.json"))).toBeFalse();
    expect(installedMachine(input, directory)).toBeUndefined();
  }, 30_000);

  test.each(["5", "6", "6 with replaced floor"])("installed census counts %s independent executions under ordinary admission", async scenario => {
    const count = scenario === "5" ? 5 : 6;
    const f = setup();
    const { input, directory, file, prior } = setupMachine(f, count);
    const open = () => installedMachine(input, directory);
    const machine = open();
    if (!machine) throw Error("no installed machine");
    f.crew.machine = machine;
    const result = await f.invoke();
    expect(f.socket.frames, JSON.stringify(result)).toHaveLength(count === 5 ? 1 : 0);
    expect(machineIndex(directory)?.repositories).toEqual([...(prior?.index.repositories ?? []), input.native.common].sort());
    if (count === 5) {
      const worker = f.worker();
      if (worker?.state !== "owned") throw Error("missing owned reservation");
      f.snapshot.sessions = [f.self, runtimeSession(worker.handle.session, { cwd: f.socket.state.worker, status: "busy" })];
      f.crew.machine = open()!;
      expect(unwrap(await f.invoke())).toContain("slot 1 held");
      expect(f.worker()).toMatchObject({ state: "owned", handle: { turn: "assigned" } });
      expect(f.socket.calls.filter(c => c === "thread/start")).toHaveLength(1);
      expect(f.worker()).toEqual(worker);
      expect(await machine.retire?.()).toBeFalse();
      unlinkSync(join(directory, "crew-members.json.current"));
      expect(open()).toBeUndefined();
      expect((await installedCrewRegistry({ spec: "alpha", action: "run" }, undefined, machine)).ok).toBeFalse();
      expect(f.worker()).toEqual(worker);
    } else {
      expect(existsSync(f.file)).toBeFalse();
      expect(f.socket.calls).not.toContain("thread/start");
      const registry = unwrap(await installedCrewRegistry({ spec: "alpha", action: "run" }, undefined, open()));
      const sample = unwrap(await registry.read("full", lease));
      expect(sample.legacy).toHaveLength(5);
      expect(sample.otherRepositoryReservations).toHaveLength(1);
      expect(await machine.retire?.()).toBeFalse();
      f.socket.state.request = "status alpha";
      expect((await f.invoke()).ok).toBeTrue();
      f.socket.state.request = "oversee-crew alpha";
      completePlan(f);
      if (scenario === "6 with replaced floor") {
        replaceFloor(input.native.common);
        expect(await machine.retire?.()).toBeFalse();
        expect(machineIndex(directory)?.repositories).toContain(input.native.common);
        prior?.assertHeld();
        return;
      }
      expect(await machine.retire?.()).toBeTrue();
      expect(machineIndex(directory)).toEqual(prior?.index);
      prior?.assertHeld();
      expect(existsSync(join(input.native.common, "spec-board/crew-machine.json"))).toBeFalse();
      expect(open()).toBeUndefined();
      expect(readFileSync(file, "utf8")).not.toBeEmpty();
      expect(sample.exclusive?.current()).toBeFalse();
    }
    expect(await machine.retire?.()).toBeFalse();
  }, 150_000);
}

function replaceFloor(common: string) {
  const floor = join(common, "spec-board/writer-floor.json");
  writeFileSync(floor + ".new", readFileSync(floor));
  renameSync(floor + ".new", floor);
}

function completePlan(f: Fixture) {
  f.publish(Object.fromEntries(["1", "2", "3", "4"].map(id => [phaseDocPath("alpha", id), phaseDoc({ id,
    pr: Number(id) % 2 ? "A" : "B", tasks: [task({ id: id + ".1", done: true, evidence: "built" })] })])));
}
