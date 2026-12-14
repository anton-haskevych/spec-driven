import { positiveClose } from "./crew-positive-git";
import { installedMachine } from "../runtime/codex/installed-machine";
import { installedMachineChecks, setupMachine } from "./crew-installed-machine-git";
import { machineIndex } from "../crew/machine-index";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { reservationDocument } from "../crew/reservations-document";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { joinedPorts } from "./crew-joined-ports";
import { nativeChecks } from "./crew-native-git";
import { cycle, restart, type Fixture } from "./crew-joined-refill-git";
import { unwrap } from "./crew-tick-fixture";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";

type Setup = Pick<Fixture, "repo" | "workers" | "socket" | "assets" | "runner"> & {
  asyncRunner: AsyncRunner; phases: ReturnType<typeof phaseDoc>[];
};

export function exclusive({ repo, workers, socket, phases, assets, runner: git, asyncRunner }: Setup, provision = true, lane = false) {
  const cwd = realpathSync(repo.dir);
  repo.git("remote", "set-url", "origin", realpathSync(repo.origin));
  const common = join(cwd, ".git");
  const hooks: Fixture["hooks"] = { beforePush: undefined };
  const runner: Runner = { run(args, opts) {
    if (lane && args.length === 3 && args[0] === process.execPath && args[1] === "test" && args[2] === "./src"
      && realpathSync(workers.get("a")!.dir) === opts?.cwd) return git.run(args, opts);
    if (args[0] !== "git") throw Error("unexpected external call");
    if (hooks.beforePush && args.includes("push")) {
      hooks.beforePush();
      return { code: 1, stdout: "", stderr: "registration refused" };
    }
    return git.run(args, opts);
  } };
  const self = runtimeSession({ source: LOCAL_CODEX, id: "controller" }, { cwd, status: "busy" });
  const snapshot: SessionSnapshot = { sessions: [self], coverage: [LOCAL_CODEX].map(source => ({ source, state: "complete" })) };
  const { crew, delegation } = joinedPorts({ cwd, common, snapshot, daemon: socket.daemon }, runner, asyncRunner);
  mkdirSync(crew.machine.directory, { recursive: true });
  crew.board.readers = crew.board.readers.filter(r => r.source.runtime === "codex");
  const generation = crypto.randomUUID();
  const port = gitRecordPort(gitAt(cwd, runner))!;
  function publish(docs: Record<string, object>) {
    const base = port.fetchTip();
    if (base.kind !== "at" && base.kind !== "absent") throw Error("unavailable fixture");
    const tip = unwrap(port.commit(base, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "Trial"));
    expect(port.push(tip, base).kind).toBe("pushed");
    return tip;
  }
  const specBranch = lane ? { cutFrom: repo.git("rev-parse", "HEAD"), shipAlone: [] } : undefined;
  if (lane) {
    repo.git("push", "-q", "origin", "HEAD:refs/heads/feat/alpha");
    workers.get("a")!.git("push", "-q", "origin", "HEAD");
  }
  const tip = publish({ [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs("alpha", phases, { owner: "spec-tests", status: "active", layout: RECORD_LAYOUT, specBranch }),
    ...Object.fromEntries((lane ? ["A", "default"] : ["A", "B"]).map(g => [prDocPath("alpha", g), notOpenedPrDoc("alpha", g)])) });
  writeFileSync(join(repo.origin, "spec-driven-worker-trial"), generation);
  writeFileSync(join(repo.origin, "spec-driven-writers.json"), JSON.stringify({
    generation, common, spec: "alpha", tip, candidate: assets, sources: [LOCAL_CODEX],
  }));
  const run = join(common, "spec-board/crew/run-alpha.md");
  const file = join(common, "spec-board/crew/reservations.json");
  const worker = () => reservationDocument(readFileSync(file, "utf8"), common)?.[0];
  const invoke = () => runCodexCommand(["--request", socket.state.request, "--skill", socket.state.skill.path,
    "--revision", assets.revision, "--legacy-project", cwd], cwd, {
    crew, runner, assets, env: { CODEX_THREAD_ID: self.ref.id }, now: () => new Date().toISOString(),
    observe: async () => { throw Error("unexpected pilot"); },
  });
  const f = { invoke, worker, repo, workers, socket, run, file, publish, snapshot, self, hooks, delegation, crew,
    runner, generation, installations: [], assets, floor: join(common, "spec-board/writer-floor.json") };
  if (provision) {
    const { input, directory } = setupMachine(f, 1);
    const machine = installedMachine(input, directory);
    if (!machine) throw Error("expected the real single-source capacity producer");
    crew.machine = machine;
  }
  return f;
}

export function exclusiveChecks(mode: "exclusive-positive" | "census" | "exclusive" | "exclusive-native" | "exclusive-floor", setup: () => Setup) {
  if (mode === "exclusive-positive") return test("exclusive installed machine witnesses worker groups across restart", async () => {
    const input = setup();
    Object.assign(input.socket.daemon, { cliVersion: "0.177.4", appServerVersion: "0.177.4" });
    const f = exclusive(input);
    expect(f.crew.writer).toBeUndefined();
    expect(machineIndex(f.crew.machine.directory)).toBeUndefined();
    await positiveClose(f, input.runner);
    expect(f.crew.machine.observation.exclusive?.()).toBeTrue();
    expect(await f.crew.machine.retire?.()).toBeFalse();
  }, 600000);
  if (mode === "census") return installedMachineChecks(() => exclusive(setup(), false));
  if (mode !== "exclusive") return nativeChecks(mode === "exclusive-native" ? "native" : "floor", () => exclusive(setup()));

  test("exclusive project registers from the actual loaded controller and dispatches once", async () => {
    const f = exclusive(setup());
    const { repo, floor, socket, self, generation, assets } = f;
    const directory = f.crew.machine.directory;
    expect(machineIndex(directory)).toBeUndefined();
    expect(existsSync(floor)).toBeFalse();
    expect(repo.git("--git-dir", repo.origin, "ls-tree", RECORD_REF, "sessions")).toBe("");
    const result = await f.invoke();
    expect(result.ok, JSON.stringify(result)).toBeTrue();
    expect(machineIndex(directory)?.configured).toEqual([LOCAL_CODEX]);
    expect(socket.frames, JSON.stringify(result)).toHaveLength(1);
    expect(JSON.parse(readFileSync(floor, "utf8"))).toMatchObject({ generation, installations: [{ source: LOCAL_CODEX, candidate: assets }] });
    expect(JSON.parse(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":" + sessionDocPath(self.ref))))
      .toMatchObject({ mode: "overseer", ref: self.ref });
    const worker = f.worker();
    if (worker?.state !== "owned") throw Error("unverified worker");
    f.snapshot.sessions = [self, runtimeSession(worker.handle.session, { cwd: socket.state.worker, status: "busy" })];
    const before = repo.git("ls-remote", "origin");
    const original = readFileSync(floor);
    f.crew.writerGeneration = crypto.randomUUID();
    expect((await restart(f)).ok).toBeFalse();
    expect(readFileSync(floor)).toEqual(original);
    expect(socket.calls).not.toContain("thread/archive");
    expect(f.worker()).toEqual(worker);
    delete f.crew.writerGeneration;
    unlinkSync(floor);
    expect((await restart(f)).ok).toBeFalse();
    expect(existsSync(floor)).toBeFalse();
    writeFileSync(floor, original);
    expect((await restart(f)).ok).toBeFalse();
    expect(repo.git("ls-remote", "origin")).toBe(before);
    expect(f.worker()).toEqual(worker);
    expect(await f.crew.machine.retire?.()).toBeFalse();
    expect(machineIndex(directory)?.configured).toEqual([LOCAL_CODEX]);
    expect(socket.frames).toHaveLength(1);
  }, 120000);

  test.each(["foreign", "incomplete", "unprovisioned", "drift", "mixed", "job", "unavailable", "unbound", "conflict", "generation"])("exclusive %s evidence holds before catalogs", async problem => {
    const f = exclusive(setup());
    const ref = { source: CLAUDE_CODE_SOURCE, id: "prior" };
    if (problem === "foreign") f.publish({ [sessionDocPath(ref)]: sessionDoc({ ref, spec: "alpha" }) });
    const provision = join(f.repo.origin, "spec-driven-writers.json");
    if (problem === "incomplete") f.socket.state.incomplete = true;
    if (problem === "unprovisioned") unlinkSync(provision);
    if (problem === "drift") writeFileSync(join(f.repo.origin, "spec-driven-worker-trial"), crypto.randomUUID());
    if (problem === "mixed") {
      const data = JSON.parse(readFileSync(provision, "utf8"));
      writeFileSync(provision, JSON.stringify({ ...data, sources: [LOCAL_CODEX, CLAUDE_CODE_SOURCE] }));
    }
    if (problem === "job") f.repo.write(".git/spec-board/interactive/unobserved", "pending");
    if (problem === "unavailable") f.crew.machine.observation.current = async () => false;
    if (problem === "generation") f.crew.writerGeneration = crypto.randomUUID();
    if (problem === "unbound") f.crew.board.readers = [];
    if (problem === "conflict") f.snapshot.sessions = [f.self, runtimeSession(ref, { cwd: f.self.cwd })];

    const before = f.repo.git("ls-remote", "origin");
    expect((await f.invoke()).ok).toBeFalse();
    expect(f.socket.calls).not.toContain("plugin/installed");
    expect(f.socket.frames).toBeEmpty();
    expect(existsSync(f.floor)).toBeFalse();
    expect(f.repo.git("ls-remote", "origin")).toBe(before);
  }, 30000);
  test("exclusive cycle protects progress, handoff, restart, refill and cleanup", async () => {
    const f = exclusive(setup());
    const ordinary = join(realpathSync(f.repo.root), "ordinary");
    copyCandidateFiles(ordinary);
    writeFileSync(join(ordinary, "skills/spec/execute.md"), "different revision");
    f.socket.state.ordinary = ordinary;
    await cycle(f);
    expect(await f.crew.machine.retire?.()).toBeFalse();
    expect(machineIndex(f.crew.machine.directory)?.repositories).toContain(f.crew.machine.native.common);
  }, 600000);
}
