import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { ObservedPr } from "../launch/interactive-pr";
import { outboxDir } from "../record/outbox";
import { CLAIM_REFS } from "../claims/remote-payload";
import type { WorkerHandle } from "../crew/worker-ownership";
import { processFixture } from "./worker-process-fixture";
import { releaseWorker } from "./crew-joined-work";
import { expect, test } from "bun:test";
import type { DecisionPorts, Notice } from "../crew/intervention";
import { questionDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import type { fixture } from "./crew-joined-start-git";
import type { joinedSocket } from "./crew-joined-socket";
import { unwrap } from "./crew-tick-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { questionDoc, sessionDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";

export type Fixture = ReturnType<typeof fixture> & {
  repo: TestRepo; socket: ReturnType<typeof joinedSocket>; workers: Map<string, WorkingCopy>;
};

export async function restart(f: Fixture, pr?: ObservedPr, recording?: import("./crew-pr-recording").RecordedClose,
  groupHost?: import("./crew-joined-ports").Input["groupHost"]) {
  const { cwd, native: { common } } = f.crew.machine;
  const census = f.crew.machine.trial && { directory: f.crew.machine.directory, generation: f.generation, origin: f.repo.git("remote", "get-url", "origin") };
  const data = { cwd, common, pr, recording, census, groupHost, writerGeneration: f.crew.writerGeneration,
    boardSources: f.crew.board.readers.map(r => r.source), snapshot: f.snapshot, daemon: f.socket.daemon, request: f.socket.state.request };
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "fixtures/codex-lifecycle/joined-restart.ts")], {
    cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, GIT_ALLOW_PROTOCOL: "file" },
    stdin: Buffer.from(JSON.stringify(data)), stdout: "pipe", stderr: "pipe", timeout: 90000,
  });
  const [code, out, err] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
  expect(code, err).toBe(0);
  return JSON.parse(out);
}

export async function launch(f: Fixture, invoke = f.invoke) {
  const { state } = f.socket;
  expect(unwrap(await invoke())).toContain("held");
  const worker = f.worker();
  if (worker?.state !== "owned") throw Error("missing owned worker");
  const { handle } = worker;
  f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "idle" })];
  return handle;
}

export function decisions(f: Fixture, human: boolean) {
  const notices: Notice[] = [];
  const time = { now: Date.now() };
  const ports: Omit<DecisionPorts, "record"> = {
    now: () => time.now, writerCurrent: (run, tip) => run.spec === "alpha" && f.repo.git("--git-dir", f.repo.origin, "rev-parse", RECORD_REF) === tip,
    authority: binding => human ? { kind: "human", binding } :
      { kind: "delegated", binding, answer: "Nearest", revision: "1", delegation: "rounding", intervention: true },
    async notify(notice) {
      notices.push(notice);
      time.now += 5000;
      return { id: notice.id, at: time.now };
    },
    async reconcile() { throw Error("unexpected redelivery"); },
  };
  f.crew.decisions = ports;
  return { notices, time };
}

export function refillChecks(setup: () => Fixture) {
  test.each(["delegated", "human"])("refill holds the slot during a %s decision", async mode => {
    const human = mode === "human";
    const f = setup();
    const { notices, time } = decisions(f, human);
    const handle = await launch(f);
    const { session, reservation: { machine, user, cwd } } = handle;
    const actor = { ref: session, host: machine };
    f.socket.state.report = "Need a rounding decision.";
    const path = questionDocPath("alpha", "q1");
    f.publish({
      [sessionDocPath(session)]: sessionDoc({ ...actor, spec: "alpha", mode: "execute", who: user,
        branch: "feat/alpha-pr-a", tree: basename(cwd), planVersion: 1, lastWriteAt: new Date().toISOString().split(".")[0] + "Z" }),
      [path]: { ...questionDoc({ about: "alpha#1", askedBy: session.id, question: "Round how?" }), askedBySession: actor },
    });
    const doc = () => JSON.parse(f.repo.git("--git-dir", f.repo.origin, "show", RECORD_REF + ":" + path));
    const result = await f.invoke();
    expect(notices, JSON.stringify(result)).toHaveLength(1);
    expect(notices[0]).toMatchObject({ spec: "alpha", phase: "1", question: "Round how?",
      ...(!human && { windowMs: 180000, recommendation: "Nearest" }) });
    time.now += 179999;
    expect((await f.invoke()).ok).toBeTrue();
    expect(doc()).not.toHaveProperty("answer");
    time.now += human ? 86400000 : 1;
    expect((await f.invoke()).ok).toBeTrue();
    if (human) expect(doc()).not.toHaveProperty("answer");
    else expect(doc().answer).toMatchObject({ text: "Nearest", by: "overseer", actor: { ref: f.self.ref } });
    const tip = f.repo.git("ls-remote", "origin");
    await f.invoke();
    expect(f.repo.git("ls-remote", "origin")).toBe(tip);
    expect(notices).toHaveLength(1);
    expect(f.worker()).toEqual({ state: "owned", handle });
    expect(f.socket.frames).toHaveLength(1);
  }, 180000);
  test("refill closes and restarts once", () => cycle(setup()), 600000);
}

export function shutdown(f: Fixture, handle: WorkerHandle, archives: WorkerHandle[]) {
  const tree = processFixture(handle, "yielded");
  const processes = tree.capture();
  if (!processes) throw Error("missing process proof");
  f.socket.state.actions = [tree.item];
  if (f.crew.writer) f.crew.writerGeneration = f.generation;
  f.crew.processReceipt = processes;
  f.socket.hooks.archived = id => {
    expect(id).toBe(handle.session.id);
    archives.push(handle);
    f.snapshot.sessions = [f.self];
  };
  return tree;
}

export async function finish(f: Fixture, handle: WorkerHandle, archives: WorkerHandle[]) {
  const { state } = f.socket;
  const phase = handle.reservation.target.id;
  const copy = f.workers.get(basename(state.worker).slice(-1))!;
  const tree = shutdown(f, handle, archives);
  f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "busy" })];
  const { head, report } = await releaseWorker(copy, handle, f);
  f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "idle" })];
  state.report = report;
  const count = archives.length;
  if (phase === "1") {
    await refuseGaps(f, handle, archives);
    await f.invoke();
    expect(f.worker()).toEqual({ state: "owned", handle });
    expect(archives).toHaveLength(count);
    state.terminals = [{ processId: tree.trial.processId }];
    tree.listing.stdout = tree.parent;
    await f.invoke();
    expect(archives).toHaveLength(count);
    expect(f.worker()).toEqual({ state: "owned", handle });
    state.terminals = [];
  }
  tree.listing.stdout = tree.parent;
  if (phase === "2") {
    const run = readFileSync(f.run, "utf8");
    writeFileSync(f.run, run.replace("state: running", "state: paused"));
  }
  const result = await f.invoke();
  expect(archives, JSON.stringify(result)).toHaveLength(count + 1);
  expect(archives.at(-1)).toEqual(handle);
  expect(unwrap(result)).toContain("closed " + head);
  expect(existsSync(f.file)).toBeFalse();
  expect(f.repo.git("ls-remote", "origin", CLAIM_REFS + "/*")).toBe("");
  expect(f.snapshot.sessions).toEqual([f.self]);
}

async function refuseGaps(f: Fixture, handle: WorkerHandle, archives: WorkerHandle[]) {
  const { machine } = f.crew;
  const { common } = machine.native;
  const dir = join(common, "spec-board");
  const name = readdirSync(dir).find(n => n.startsWith("crew-released-"));
  if (!name) throw Error("missing release readback");
  const file = join(dir, name);
  const held = async () => {
    expect((await f.invoke()).ok).toBeFalse();
    expect(f.worker()).toEqual({ state: "owned", handle });
    expect(archives).toBeEmpty();
    expect(f.socket.frames).toHaveLength(1);
  };
  renameSync(file, file + ".lost");
  await held();
  renameSync(file + ".lost", file);
  if (!f.crew.writer) {
    f.socket.state.incomplete = true;
    await held();
    f.socket.state.incomplete = false;
  }
  const current = machine.observation.current;
  machine.observation.current = async () => false;
  await held();
  machine.observation.current = current;
  const dirty = join(handle.reservation.cwd, "uncommitted");
  const queue = join(outboxDir(common), "late.json");
  mkdirSync(outboxDir(common), { recursive: true });
  for (const path of [dirty, queue]) {
    writeFileSync(path, "unverified");
    await held();
    unlinkSync(path);
  }
}

export async function cycle(f: Fixture) {
  const { state, frames } = f.socket;
  const archives: WorkerHandle[] = [];
  if (f.crew.writer) writeFileSync(join(f.repo.origin, "spec-driven-worker-trial"), f.generation);
  for (const copy of f.workers.values()) copy.git("push", "-q", "origin", "HEAD");
  const first = await launch(f);
  const { notices } = decisions(f, true);
  f.snapshot.sessions = [f.self, runtimeSession(first.session, { cwd: state.worker, status: "busy" })];
  const run = readFileSync(f.run, "utf8");
  expect((await f.invoke()).ok).toBeTrue();
  expect(frames).toHaveLength(1);
  expect(notices).toBeEmpty();
  expect(f.worker()).toEqual({ state: "owned", handle: first });
  await finish(f, first, archives);
  expect(frames).toHaveLength(1);
  const dir = join(f.crew.machine.native.common, "spec-board");
  const closed = join(dir, readdirSync(dir).find(name => name.endsWith(".closed"))!);
  const archived = closed.slice(0, -7) + ".archived";
  unlinkSync(closed);
  renameSync(archived, archived + ".missing");
  expect((await restart(f)).ok).toBeFalse();
  expect(frames).toHaveLength(1);
  renameSync(archived + ".missing", archived);
  delete f.crew.writerGeneration;
  delete f.crew.processReceipt;
  delete f.crew.decisions;
  Object.assign(state, { worker: "", archived: false, workerId: "worker2", turn: "assigned2",
    input: undefined, name: null, report: "", actions: [] });
  if (!f.crew.writer) {
    f.socket.state.incomplete = true;
    expect((await restart(f)).ok).toBeFalse();
    expect(frames).toHaveLength(1);
    expect(existsSync(closed)).toBeFalse();
    f.socket.state.incomplete = false;
  }
  const second = await launch(f, () => restart(f));
  expect(existsSync(closed)).toBeTrue();
  expect(second.turn).not.toBe(first.turn);
  expect(second.reservation.slot).toBe(first.reservation.slot);
  expect(second.reservation.target.id).toBe("2");
  expect(second.reservation.launchKey).not.toBe(first.reservation.launchKey);
  expect((await f.invoke()).ok).toBeTrue();
  await finish(f, second, archives);
  expect(frames).toHaveLength(2);
  expect(f.socket.calls.filter(m => m === "thread/start")).toHaveLength(2);
  expect(archives).toEqual([first, second]);
  expect(f.socket.calls.filter(m => m === "thread/archive")).toHaveLength(2);
  expect(f.socket.calls).not.toContain("thread/resume");
  expect(readdirSync(dir).filter(n => n.endsWith(".closed"))).toHaveLength(2);
  expect(readdirSync(dir).filter(n => n.startsWith("crew-released-"))).toHaveLength(2);
  expect(readFileSync(f.run, "utf8")).toBe(run.replace("state: running", "state: paused"));
}
