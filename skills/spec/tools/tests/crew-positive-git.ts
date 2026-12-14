import { expect } from "bun:test";
import { machineIndex } from "../crew/machine-index";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runCodexCommand } from "../codex";
import type { WorkerGroups } from "../runtime/codex/worker-groups";
import { helpers, finiteChild } from "./crew-positive-host";
import { launch, restart, type Fixture } from "./crew-joined-refill-git";
import { runtimeSession } from "./runtime-claim-factories";
import type { Runner } from "../core/run";
import { routeGh, stubRunner } from "./stub-runner";

function worker(f: Fixture, kernel: WorkerGroups | undefined, isolatedRunner: Runner) {
  const { assets, crew, generation, installations } = f;
  const { worker: cwd, workerId } = f.socket.state;
  const branch = f.workers.get(basename(cwd).slice(-1))!.git("branch", "--show-current");
  const base = routeGh(stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]), f.runner);
  const runner: Runner = { run(argv, opts) {
    if (argv[0] !== process.execPath) return base.run(argv, opts);
    expect(argv).toEqual([process.execPath, "test"]);
    expect(opts?.cwd).toBe(cwd);
    return isolatedRunner.run(argv, opts);
  } };
  const joined = { ...crew, groups: kernel, worker: crew.writer ? { generation, installations, runner } : { runner } };
  return (args: string[]) => runCodexCommand(args, cwd, { runner, assets, crew: joined, env: { CODEX_THREAD_ID: workerId },
    now: () => new Date().toISOString(), observe: async () => { throw Error("unexpected pilot"); } });
}

async function awaitRequest(f: Fixture, result: ReturnType<typeof runCodexCommand>) {
  const dir = join(f.crew.machine.native.common, "spec-board");
  const completed = result.then(() => false);
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (readdirSync(dir).some(n => n.endsWith(".group.request"))) return true;
    if (!await Promise.race([completed, Bun.sleep(25).then(() => true)])) return false;
  }
  return false;
}

function commands(f: Fixture, isolatedRunner: Runner) {
  const { state } = f.socket;
  let pid = 30000;
  const kernel: WorkerGroups = {
    pid, parent: () => "verified-parent",
    leader: id => id === pid ? { pid, group: pid, parent: "verified-parent", start: String(pid), executable: process.execPath } : undefined,
    members: id => id === pid ? "present" : "empty",
  };
  f.crew.groups = kernel;
  const invoke = worker(f, kernel, isolatedRunner);
  return async (...command: string[]) => {
    kernel.pid = ++pid;
    const skill = join(f.assets.root, "skills/spec/SKILL.md");
    const args = ["--revision", f.assets.revision, "--skill", skill, "--request", "execute alpha 1",
      "--legacy-project", state.worker, ...(command.length ? ["--", ...command] : [])];
    const tail = args.map(s => s.includes(" ") ? '"' + s + '"' : s).join(" ");
    const text = "GIT_ALLOW_PROTOCOL=file exec " + process.execPath + " " + join(f.assets.root, "skills/spec/tools/codex.ts") + " " + tail;
    const item = { type: "commandExecution", command: "/bin/zsh -c '" + text + "'", id: "exec-" + pid,
      source: "unifiedExecStartup", cwd: state.worker, processId: String(pid + 5000), status: "inProgress", exitCode: null, aggregatedOutput: null };
    state.actions.unshift(item);
    const result = invoke(args);
    expect(await awaitRequest(f, result), "worker must await independent live group observation").toBeTrue();
    const observed = await f.invoke();
    expect(observed, JSON.stringify(observed)).toMatchObject({ ok: true, value: expect.stringContaining("observed command") });
    const answer = await result;
    if (!answer.ok) throw Error(answer.reason);
    Object.assign(item, { status: "completed", exitCode: 0, aggregatedOutput: answer.value + "\n" });
    pid++;
    return answer.value;
  };
}

export async function positiveClose(f: Fixture, isolatedRunner: Runner) {
  const { state } = f.socket;
  if (f.crew.writer) writeFileSync(join(f.repo.origin, "spec-driven-worker-trial"), f.generation);
  for (const copy of f.workers.values()) copy.git("push", "-q", "origin", "HEAD");
  const handle = await launch(f);
  f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "busy" })];
  if (f.crew.writer) f.crew.writerGeneration = f.generation;
  const invoke = commands(f, isolatedRunner);
  expect(await invoke()).toContain("Claim taken");
  const { roster, checked, stateOf } = helpers(f);
  const copy = f.workers.get(basename(state.worker).slice(-1))!;
  copy.write("words.test.ts", 'import { expect, test } from "bun:test"; import { words } from "./words"; test("blank", () => expect(words("")).toBe(0));');
  copy.write("words.ts", 'export function words(text: string) { return text.trim() ? text.trim().split(/\\s+/).length : 0; }');
  expect(await invoke("worker", "test", "alpha", "1")).toContain("Tests passed");
  expect(await invoke("worker", "commit", "alpha", "1", "words.ts", "words.test.ts", "0", "2")).toContain("Committed");
  const head = copy.git("rev-parse", "HEAD");
  if (f.crew.machine.trial) await refuseUnobservedTick(f, isolatedRunner);
  expect(await invoke("phase", "tick", "alpha", "1", "1.1")).toContain("Recorded");
  expect(await invoke("phase", "note", "alpha", "1", "Counted words.")).toContain("Note saved");
  const final = await invoke("handoff", "alpha", "1");
  expect(final).toContain(head);
  state.report = final.slice(final.indexOf("\n") + 1);
  const root = f.snapshot.sessions.find(s => s.ref.id === state.workerId)!;
  root.status = "idle";
  writeFileSync(roster, JSON.stringify(f.snapshot));
  if (f.crew.machine.trial) await verifyExclusiveRestart(f, roster);
  stateOf.changed = true;
  expect(await restart(f, undefined, undefined, { roster })).toMatchObject({ ok: true, value: expect.stringContaining("held") });
  expect(f.socket.calls).not.toContain("thread/archive");
  stateOf.changed = false;
  const live = await finiteChild(f.repo.root);
  const groupHost = { roster, member: { group: 30003, pid: live.child.pid, file: live.ready } };
  try {
    const held = await restart(f, undefined, undefined, groupHost);
    expect(held).toMatchObject({ ok: true, value: expect.stringContaining("worker process group present") });
    expect(live.child.exitCode).toBeNull();
    expect(f.worker()).toEqual({ state: "owned", handle });
    expect(f.socket.calls).not.toContain("thread/archive");
  } finally { await live.finish(); }
  const closed = await restart(f, undefined, undefined, groupHost);
  expect(closed).toMatchObject({ ok: true, value: "alpha closed " + head });
  expect(checked.size).toBe(4);
  expect(existsSync(f.file)).toBeFalse();
  expect(f.socket.calls.filter(m => m === "thread/archive")).toHaveLength(1);
  expect(f.socket.calls).not.toContain("thread/resume");
  expect(f.socket.frames).toHaveLength(1);
}

async function verifyExclusiveRestart(f: Fixture, roster: string) {
  const { machine } = f.crew;
  const { state, frames, calls } = f.socket;
  const enrolled = machineIndex(machine.directory);
  const worker = readFileSync(f.file);
  const floor = join(machine.native.common, "spec-board/writer-floor.json");
  const bytes = readFileSync(floor);
  expect(enrolled?.configured).toEqual([f.self.ref.source]);
  expect(f.crew.writerGeneration).toBeUndefined();
  expect(JSON.parse(bytes.toString())).toMatchObject({ schemaVersion: 2, generation: f.generation });
  state.incomplete = true;
  try { expect((await restart(f, undefined, undefined, { roster })).ok).toBeFalse(); }
  finally { state.incomplete = false; }
  expect(readFileSync(floor)).toEqual(bytes);
  expect(readFileSync(f.file)).toEqual(worker);
  expect(machineIndex(machine.directory)).toEqual(enrolled);
  expect(calls).not.toContain("thread/archive");
  expect(frames).toHaveLength(1);
}

async function refuseUnobservedTick(f: Fixture, runner: Runner) {
  const { state } = f.socket;
  const refs = f.repo.git("ls-remote", "origin");
  const before = readFileSync(f.file);
  const result = await worker(f, undefined, runner)([
    "--revision", f.assets.revision, "--skill", join(f.assets.root, "skills/spec/SKILL.md"),
    "--request", "execute alpha 1", "--legacy-project", state.worker, "--", "phase", "tick", "alpha", "1", "1.1",
  ]);
  expect(result.ok).toBeFalse();
  expect(f.repo.git("ls-remote", "origin")).toBe(refs);
  expect(readFileSync(f.file)).toEqual(before);
}
