import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nativeThread } from "./codex-fixture";
import { installedCommand } from "./installed-commands";
import { activityReview, reviewReceipt } from "./crew-review-fixture";
import { exclusive } from "./crew-exclusive-git";
import { setupMachine } from "./crew-installed-machine-git";
import { runCodexCommand } from "../codex";
import { phaseDocPath } from "../plan/kinds";
import { phaseDoc, task } from "./record-factories";
import { packagedCycle } from "./crew-packaged-cycle";
import { machineIndex } from "../crew/machine-index";

type Setup = Parameters<typeof exclusive>[0];

export function prepare(setup: Setup, recordKernel = false) {
  const f = exclusive(setup, false, true);
  const { socket, assets, generation, self } = f;
  const { directory, input: { cwd, native: { common } }, census } = setupMachine(f, 1);
  const observer = census.observers[0]!;
  socket.hooks.outside = new Map();
  for (const id of ["former-1", "former-2", "former-3"]) {
    const row = nativeThread(id, observer.cwd, observer.thread);
    if (id !== "former-1") row.thread.forkedFromId = null;
    socket.hooks.outside.set(id, row);
  }
  const home = join(directory, "../..");
  const bin = join(home, "bin");
  mkdirSync(bin);
  installedCommand(bin, "codex", socket.daemon);
  const blocked = join(home, "unexpected");
  for (const name of ["claude", "gh"]) writeFileSync(join(bin, name),
    '#!/bin/sh\necho "$0" >> "' + blocked + '"\nexit 99\n', { mode: 0o700 });
  const { socketPath, cliVersion, appServerVersion } = socket.daemon;
  writeFileSync(join(directory, "crew-delegation.json"), JSON.stringify({
    schema: 1, common, generation, spec: "alpha", candidate: assets, daemon: { socketPath, cliVersion, appServerVersion },
    ...(recordKernel ? activityReview(cwd).review : reviewReceipt(cwd)),
  }), { mode: 0o600 });
  const initialize = () => ({ codexHome: join(home, ".codex") });
  socket.hooks.native = method => method === "initialize" ? initialize() : undefined;
  function launch(id: string, path: string, request: string, skill: string, ...tail: string[]) {
    const args = [join(assets.root, "skills/spec/tools/codex.ts"), "--trial-crew", "--revision", assets.revision, "--skill", skill, "--request", request];
    const preload = recordKernel ? ["--preload", join(import.meta.dir, "fixtures/codex-lifecycle/worker-kernel.ts")] : [];
    const child = Bun.spawn([process.execPath, ...preload, ...args, ...(tail.length ? ["--", ...tail] : [])], {
      cwd: path, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 600000,
      env: { PATH: bin + ":" + process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR, CODEX_THREAD_ID: id,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_COMMITTER_NAME: "spec-tests",
        GIT_AUTHOR_EMAIL: "spec-tests@example.com", GIT_COMMITTER_EMAIL: "spec-tests@example.com" },
    });
    const result = Promise.all([child.exited, child.stdout.text(), child.stderr.text()]).then(([code, text, error]) => ({ code, text, error }));
    return { child, result, args };
  }
  const controller = () => launch(self.ref.id, cwd, socket.state.request, socket.state.skill.path);
  return { f, directory, blocked, controller, launch, initialize, home };
}

export function installedChecks(setup: () => Setup) {
  test("packaged controller and workers close both phases from a single request", () =>
    packagedCycle(prepare(setup(), true)), 900000);
  test("completed rows without archived dispatches cannot retire a named controller", async () => {
    const f = exclusive(setup(), false, true);
    const { directory, input } = setupMachine(f, 6);
    const { installedMachine } = await import("../runtime/codex/installed-machine");
    const machine = installedMachine(input, directory)!;
    const { cwd, origin, generation, spec } = input;
    f.crew.machine = machine;
    f.crew.board.crewOrigin = { path: origin, generation, spec };
    await f.invoke();
    expect(existsSync(f.run)).toBeTrue();
    expect(f.socket.frames).toBeEmpty();
    f.publish(Object.fromEntries(["1","2"].map(id => [phaseDocPath(spec, id), phaseDoc({ id, pr: "A",
      needs: id === "2" ? ["1"] : [], tasks: [task({ id: id + ".1", done: true, evidence: "claimed" })] })])));
    const before = f.repo.git("ls-remote", "origin");
    const result = await runCodexCommand(["--request", "oversee-crew alpha", "--skill", f.socket.state.skill.path,
      "--revision", f.assets.revision], cwd, { runner: input.runner, assets: f.assets, env: { CODEX_THREAD_ID: f.self.ref.id },
      crew: f.crew, now: () => new Date().toISOString(), observe: async () => { throw Error("unexpected pilot"); } });
    expect(result.ok, JSON.stringify(result)).toBeFalse();
    expect(f.repo.git("ls-remote", "origin")).toBe(before);
    expect(machineIndex(directory)).toBeDefined();
    expect(readFileSync(f.run, "utf8")).toContain("state: running");
  }, 120000);

  test("packaged launch keeps the named root diagnostic when check-only recovery fails", async () => {
    const { f, blocked, controller, initialize } = prepare(setup());
    const { hooks, calls, frames, state } = f.socket;
    hooks.native = (method, params) => {
      if (method === "initialize") return initialize();
      if (method === "thread/read" && params.threadId === state.workerId && params.includeTurns && state.name)
        return { thread: { id: state.workerId } };
    };
    const result = await controller().result;
    expect(existsSync(blocked)).toBeFalse();
    expect(result.code).toBe(1);
    expect(f.worker()).toMatchObject({ state: "outcome-unknown", session: { id: state.workerId } });
    expect(calls.filter(call => call === "thread/start")).toHaveLength(1);
    expect(frames).toBeEmpty();
    expect(calls).not.toContain("thread/archive");
    expect(result.text).toContain("named worker history");
    expect(result.text).toContain("Recovery");
  }, 120000);

  test.each(["ack", "lost"])("packaged alias binds provision and launches through the real command with %s response", async response => {
    const { f, directory, blocked, controller } = prepare(setup());
    const { state, skills, frames, calls } = f.socket;
    state.skill = skills[1]!;
    state.request = "alpha";
    state.waiting = true;
    state.lose = response === "lost";
    // Each RPC fits its deadline, but the complete admission spans more than 15 seconds.
    if (response === "ack") f.socket.hooks.emptyReadDelay = 8000;
    const result = await controller().result;
    expect(existsSync(blocked)).toBeFalse();
    expect(frames.length, JSON.stringify({ result, calls: calls.slice(-7) })).toBe(1);
    expect(f.worker()?.state, JSON.stringify(result)).toBe("owned");
    expect(f.socket.emptyReads).toEqual(["unnamed", "alpha execute 1"]);
    expect(calls.filter(call => call === "thread/start")).toHaveLength(1);
    expect(machineIndex(directory)?.repositories).toEqual([f.crew.machine.native.common]);
    expect(calls).not.toContain("thread/archive");
    expect(result.text).toContain("held");
    expect(result.error).toBe("");
  }, 240000);
}
