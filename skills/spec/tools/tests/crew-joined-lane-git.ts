import { reviewReceipt } from "./crew-review-fixture";
import { expect } from "bun:test";
import { realpathSync, readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { runCodexCommand } from "../codex";
import { CLAIM_REFS } from "../claims/remote-payload";
import { machineIndex, prepareMachine } from "../crew/machine-index";
import type { WorkerHandle } from "../crew/worker-ownership";
import { shutdown, type Fixture } from "./crew-joined-refill-git";
import { releaseWorker } from "./crew-joined-work";
import { unwrap } from "./crew-tick-fixture";
import { runtimeSession } from "./runtime-claim-factories";

export async function laneCycle(f: Fixture) {
  const { crew, repo, generation, assets, socket: { state, frames } } = f;
  const { cwd, native: { common }, directory, runner, enrollment } = crew.machine;
  if (!crew.machine.trial) {
    expect(prepareMachine(directory, common, runner, enrollment)).toBeDefined();
    delete crew.machine.enrollment;
    writeFileSync(join(repo.origin, "spec-driven-worker-trial"), generation);
  }
  crew.board.crewOrigin = { path: realpathSync(repo.origin), generation, spec: "alpha" };
  const external = crew.board.asyncRunner;
  const calls: string[] = [];
  crew.board.asyncRunner = { run(args, options) {
    if (args[0] !== "git") calls.push(args.join(" "));
    return external.run(args, options);
  } };
  const lane = f.workers.get("a")!;
  if (lane.git("rev-parse", "HEAD") === repo.git("rev-parse", "HEAD")) lane.git("push", "-q", "origin", "HEAD");
  delete crew.machine.delegation;
  const { socketPath, cliVersion, appServerVersion } = f.socket.daemon;
  const daemon = { socketPath, cliVersion, appServerVersion };
  writeFileSync(join(directory, "crew-delegation.json"), JSON.stringify({
    schema: 1, common, spec: "alpha", generation, candidate: assets, daemon, ...reviewReceipt(cwd),
  }), { mode: 0o600 });
  const archived: WorkerHandle[] = [];
  f.socket.hooks.native = method => {
    if (method === "thread/start" && state.archived && archived.length === 1) {
      f.socket.previous.set(state.workerId, { ...state });
      Object.assign(state, { archived: false, worker: "", workerId: "worker2", turn: "assigned2",
        input: undefined, name: null, report: "", actions: [] });
    }
    return undefined;
  };
  const heads: string[] = [];
  const clock = { async sleep() {
    const row = f.worker();
    if (row?.state !== "owned") throw Error("expected a reserved turn");
    const { handle } = row;
    expect(frames).toHaveLength(archived.length + 1);
    const tree = shutdown(f, handle, archived);
    f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "busy" })];
    const copy = f.workers.get(basename(state.worker).slice(-1))!;
    const { report, head } = await releaseWorker(copy, handle, f, true);
    heads.push(head);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat/alpha")).toBe(head);
    tree.listing.stdout = tree.parent;
    state.report = report;
    f.snapshot.sessions = [f.self, runtimeSession(handle.session, { cwd: state.worker, status: "idle" })];
    if (heads.length === 1) await verifyHolds(f, head, archived, tree.item);
  } };
  const result = await runCodexCommand(["--request", state.request, "--skill", state.skill.path, "--revision", assets.revision],
    cwd, { runner, assets, env: { CODEX_THREAD_ID: f.self.ref.id }, crew: Object.assign(crew, { clock }),
      now: () => new Date().toISOString(), observe: async () => { throw Error("unexpected pilot"); } });
  expect(result.ok, JSON.stringify({ result, frames: frames.length, heads })).toBeTrue();
  const report = unwrap(result);
  if (crew.machine.trial) {
    expect(report).toContain("crew finished");
    expect(f.repo.git("--git-dir", repo.origin, "show", "-s", "--format=%s", "refs/spec-board/record")).toBe("record: finish alpha crew");
    expect(machineIndex(directory)).toBeUndefined();
    expect(readFileSync(f.run, "utf8")).toContain("state: finished");
    expect(repo.git("--git-dir", repo.origin, "ls-tree", "refs/spec-board/record", "sessions")).toBe("");
  }
  expect(calls).toBeEmpty();
  expect(report.split("alpha closed ").length, report).toBe(3);
  expect(archived.map(h => h.reservation.target.id)).toEqual(["1", "2"]);
  expect(new Set(archived.map(h => h.turn)).size).toBe(2);
  expect(new Set(archived.map(h => h.reservation.launchKey)).size).toBe(2);
  expect(frames).toHaveLength(2);
  expect(existsSync(f.file)).toBeFalse();
  expect(repo.git("ls-remote", "origin", CLAIM_REFS + "/*")).toBe("");
  expect(readdirSync(join(common, "spec-board")).filter(n => n.endsWith(".closed"))).toHaveLength(2);
  for (const id of ["1", "2"]) expect(repo.git("--git-dir", repo.origin, "show", "feat/alpha:src/work-" + id + ".ts")).toContain(id);
}

async function verifyHolds(f: Fixture, head: string, archived: WorkerHandle[], action: object) {
  const { repo, socket: { state } } = f;
  const row = f.worker();
  const ref = "refs/heads/feat/alpha";
  const main = repo.git("rev-parse", "main");
  repo.git("--git-dir", repo.origin, "update-ref", ref, main, head);
  await f.invoke();
  expect(archived).toBeEmpty();
  expect(f.worker()).toEqual(row);
  repo.git("--git-dir", repo.origin, "update-ref", ref, head, main);
  state.actions.push({ ...action, id: "other" });
  await f.invoke();
  expect(archived).toBeEmpty();
  expect(f.worker()).toEqual(row);
  state.actions.pop();
}
