import { expect, test } from "bun:test";
import { readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { claimOriginKey } from "../claims/managed-store";
import { readOriginClaims } from "../claims/remote-read";
import { gitAt, stateDirIn } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { noPullRequests } from "./support/runtime/codex/crew-delivery";
import { pairedRegistry, registryGit } from "./crew-capacity-fixture";
import { workerCheckout } from "./support/runtime/codex/crew-worker-read";
import { CLAUDE_CODE_SOURCE } from "../sessions/session-doc";
import { stampSession } from "../sessions/stamp";
import { registryFixture } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { cleanupFixture } from "./worker-cleanup-fixture";
import { receiptFixture } from "./worker-receipt-fixture";
import type { checkCrewSeed, checkWorkerSeed, CrewSeed } from "./fixtures/codex-lifecycle/crew-setup";
import { createTree } from "./tree";

export function crewSetupChecks(check: typeof checkCrewSeed, workerCheck: typeof checkWorkerSeed, runner: Runner, asyncRunner: AsyncRunner) {
  test.each(["foreground", "yielded", "dirty checkout", "changed grant"] as const)(
    "private cleanup evidence without registration checks %s", async fault => {
      const env = { GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "Trial Owner" };
      const seeded = runner.run([process.execPath, join(import.meta.dir, "fixtures/codex-lifecycle/crew-setup.ts")], { env });
      expect(seeded.code, seeded.stderr).toBe(0);
      const seed: CrewSeed = JSON.parse(seeded.stdout);
      const tree = createTree("cleanup-machine-");
      const local: Runner = { run: (argv, options) => runner.run(argv, { ...options, env: { ...options?.env, ...env } }) };
      try {
        const mode = fault === "foreground" ? fault : "yielded";
        const f = cleanupFixture(tree, mode, { seed, check: workerCheck, runner: local });
        const git = gitAt(seed.cwd, local);
        const refs = () => unwrap(git.out(["ls-remote", "origin"]));
        const before = refs();
        const crew = stateDirIn(f.controller.common, "crew");
        const run = join(crew, "run-alpha.md");
        const initial = readFileSync(run, "utf8");
        await f.approve();
        f.hooks.end = () => {
          if (fault === "dirty checkout") writeFileSync(join(seed.root, "worker/keep"), "preserve");
          if (fault === "changed grant") writeFileSync(join(seed.root, "origin.git/spec-driven-worker-trial"), crypto.randomUUID());
        };
        const result = await f.reply();
        if (fault === "foreground" || fault === "yielded") {
          expect(result).toMatchObject({ ok: true, value: { kind: "cleanup-observed", capacity: "hold", mode } });
          expect(workerCheck(seed, local, f.saved()).view.paths().some(p => p.startsWith("sessions/"))).toBeFalse();
        } else {
          expect(result).toMatchObject({ ok: false, capacity: "hold" });
          if (fault === "dirty checkout") expect(readFileSync(join(seed.root, "worker/keep"), "utf8")).toBe("preserve");
        }
        expect(f.saved()?.state).toBe("owned");
        expect(f.archives()).toBeEmpty();
        expect(f.interrupts).toBeEmpty();
        expect((await f.reply()).ok).toBeFalse();
        expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
        expect(readFileSync(run, "utf8")).toBe(initial);
        expect(readdirSync(crew).sort()).toEqual(["reservations.json", "run-alpha.md"]);
        expect(refs()).toBe(before);
      } finally { tree.cleanup(); rmSync(seed.root, { recursive: true, force: true }); }
    }, 45_000);

  test.each(["receipt", "branch switch", "replaced session", "dirty before archive", "replaced marker"])(
    "private single worker without registration checks %s", async fault => {
    const dir = join(import.meta.dir, "fixtures/codex-lifecycle");
    const env = { GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "Trial Owner" };
    const seeded = runner.run([process.execPath, join(dir, "crew-setup.ts")], { env });
    expect(seeded.code, seeded.stderr).toBe(0);
    const seed: CrewSeed = JSON.parse(seeded.stdout);
    const tree = createTree("receipt-machine-");
    const local: Runner = { run: (argv, options) => runner.run(argv, { ...options, env: { ...options?.env, ...env } }) };
    try {
      const { cwd, request } = seed;
      const git = gitAt(cwd, local);
      const before = unwrap(git.out(["ls-remote", "origin"]));
      const uninstalled = runner.run([process.execPath, "-e", `
        import { runInstalledWorkerReceipt } from ${JSON.stringify(join(dir, "worker.ts"))};
        console.log((await runInstalledWorkerReceipt(JSON.parse(process.argv[1]), "question")).ok);`, seeded.stdout], { cwd, env });
      expect(uninstalled.stdout.trim(), uninstalled.stderr).toBe("false");
      const f = receiptFixture(tree, { seed, check: workerCheck, runner: local });
      await f.approve();
      const start = f.transport.start;
      f.transport.start = async (call, signal) => {
        const result = await start(call, signal);
        if (fault === "branch switch" && call.method === "thread/name/set")
          unwrap(gitAt(request.choices[0]!.assignment.path, local).out(["switch", "-c", "replacement"]));
        if (fault === "replaced session" && call.method === "thread/name/set") {
          const worker = f.saved();
          if (worker?.state !== "outcome-unknown" || !worker.session) throw Error("missing session");
          worker.session.id = "replacement";
          writeFileSync(stateDirIn(f.controller.common, "crew", "reservations.json"),
            JSON.stringify({ schemaVersion: 1, workers: [worker] }));
        }
        return result;
      };
      const result = await f.reply();
      if (fault !== "branch switch" && fault !== "replaced session") {
        expect(result).toMatchObject({ ok: true, value: { kind: "delivered", capacity: "hold" } });
        if (!result.ok || result.value.kind !== "delivered") throw Error("missing receipt");
        const received: typeof result.value = JSON.parse(JSON.stringify(result.value));
        const { handle } = received.turn;
        const crew = stateDirIn(f.controller.common, "crew");
        const run = join(crew, "run-alpha.md");
        const initial = readFileSync(run, "utf8");
        const reconnect = await f.reconnect(received);
        if (!reconnect.ok || reconnect.value.kind !== "reconnected") throw Error("missing observation");
        expect(f.saved()).toEqual({ state: "owned", handle });
        expect(f.archives()).toBeEmpty();
        f.confirm(reconnect.value.question);
        if (fault === "dirty before archive") writeFileSync(join(handle.reservation.cwd, "keep"), "local work");
        if (fault === "replaced marker") {
          const marker = join(seed.root, "origin.git", "spec-driven-worker-trial");
          unlinkSync(marker);
          writeFileSync(marker, seed.generation);
        }
        const archived = await f.archive(received);
        if (fault === "receipt") {
          expect(archived).toEqual({ ok: true, value: { kind: "archived", capacity: "release", handle } });
          expect(f.archives()).toEqual([{ method: "thread/archive", threadId: handle.session.id }]);
          expect(readdirSync(crew)).toEqual(["run-alpha.md"]);
          expect(check(seed, local).view.paths().some(p => p.startsWith("sessions/"))).toBeFalse();
        } else {
          expect(archived).toMatchObject({ ok: false, capacity: "hold" });
          expect(f.archives()).toBeEmpty();
          expect(f.saved()).toEqual({ state: "owned", handle });
        }
        expect(readFileSync(run, "utf8")).toBe(initial);
        expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      } else {
        expect(result.ok).toBeFalse();
        const id = fault === "replaced session" ? "replacement" : "fresh";
        expect(f.saved()).toMatchObject({ state: "outcome-unknown", session: { id } });
        expect(f.calls.some(c => c.method === "turn/start")).toBeFalse();
      }
      expect(unwrap(git.out(["ls-remote", "origin"]))).toBe(before);
      expect((await f.reply()).ok).toBeFalse();
      expect(f.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
    } finally { tree.cleanup(); rmSync(seed.root, { recursive: true, force: true }); }
  }, 45_000);

  test("private crew seed survives JSON transport and reaches the receipt question without launching", async () => {
    const dir = join(import.meta.dir, "fixtures/codex-lifecycle");
    const env = { GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "Trial Owner" };
    const seeded = runner.run([process.execPath, join(dir, "crew-setup.ts")], { env });
    expect(seeded.code, seeded.stderr).toBe(0);
    const seed: CrewSeed = JSON.parse(seeded.stdout);
    const { root, cwd, request, plan } = seed;
    const tree = createTree("crew-machine-");
    try {
      const attempts: string[] = [];
      const registryRunner = registryGit(runner, attempts, env);
      const { common, project, owner, view } = check(seed, registryRunner);
      const choice = request.choices[0]!;
      expect(owner).toBe(env.GIT_AUTHOR_NAME);
      expect(view.paths().some(path => path.startsWith("sessions/"))).toBeFalse();
      expect(readdirSync(stateDirIn(common))).toEqual(["crew"]);
      const git = gitAt(cwd, registryRunner);
      const refs = () => unwrap(git.out(["ls-remote", "origin"]));
      const before = refs();
      const redirected = runner.run([process.execPath, join(dir, "crew-setup.ts")],
        { env: { ...env, GIT_DIR: join(root, "unrelated") } });
      expect(redirected.code).not.toBe(0);
      expect(redirected.stderr).toContain("redirected repository");
      const uninstalled = runner.run([process.execPath, "-e", `
        import { registerCrewTrial } from ${JSON.stringify(join(dir, "crew-register.ts"))};
        console.log((await registerCrewTrial(JSON.parse(process.argv[1]))).ok);`, seeded.stdout], { cwd, env });
      expect(uninstalled.stdout.trim(), uninstalled.stderr).toBe("false");
      expect(refs()).toBe(before);

      expect(() => check(seed, runner)).toThrow("owner");
      expect(() => check({ ...seed, generation: crypto.randomUUID() }, registryRunner)).toThrow("origin");
      const port = gitRecordPort(git)!;
      const changed = view.paths().map(path => ({ path,
        text: serializeDoc(path === META_PATH ? { layout: RECORD_LAYOUT - 1 } : view.doc(path)) }));
      const older = unwrap(port.commit({ kind: "absent" }, changed, "Older layout"));
      expect(() => check({ ...seed, plan: older }, registryRunner)).toThrow("board");
      unwrap(git.out(["remote", "set-url", "--push", "origin", cwd]));
      expect(() => check(seed, registryRunner)).toThrow("origin");
      unwrap(git.out(["config", "--unset", "remote.origin.pushurl"]));
      const moved = structuredClone(seed);
      moved.request.choices[0]!.target.id = "2";
      expect(() => check(moved, registryRunner)).toThrow("assignment");
      const crew = stateDirIn(common, "crew", "run-alpha.md");
      const text = readFileSync(crew, "utf8");
      writeFileSync(crew, text.replace("workers: 1", "workers: 2"));
      expect(() => check(seed, registryRunner)).toThrow("crew");
      writeFileSync(crew, text);
      const dirty = join(choice.assignment.path, "dirty");
      writeFileSync(dirty, "preserve");
      expect(() => check(seed, registryRunner)).toThrow("checkout");
      unlinkSync(dirty);
      expect(refs()).toBe(before);
      check(seed, registryRunner);

      const registry = registryFixture(cwd, common, owner);
      const { native, row, live } = registry;
      const [stamp] = stampSession(view, { ref: native.own, who: owner, host: native.holder.host,
        tree: "work", branch: "main" }, new Date(), { mode: "overseer", spec: request.spec });
      if (stamp?.op !== "replace") throw Error("missing stamp");
      const sha = unwrap(port.commit({ kind: "at", sha: plan }, [{ path: stamp.path, text: serializeDoc(stamp.doc) }], "Register"));
      expect(port.push(sha, { kind: "absent" }).kind).toBe("pushed");
      expect(() => check(seed, registryRunner)).toThrow("origin");
      const registered = refs();
      const inputs = unwrap(await loadRuntimeBoardInputs(cwd, { local: false }, {
        runner: registryRunner, asyncRunner: project.prFixture(asyncRunner),
        readers: live.snapshot.coverage.map(coverage => ({
          source: coverage.source, read: async () => ({ coverage: [coverage], sessions: coverage.source.runtime === "codex" ? [row] : [] }),
        })),
        legacySource: CLAUDE_CODE_SOURCE,
        remote: { holder: native.holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(registryRunner) },
      }));
      expect(noPullRequests(inputs, request.spec)).toBeTrue();
      const f = workerPassFixture(tree, { common, projectDir: cwd, runner: registryRunner });
      const { controller } = f;
      controller.owner.user = owner;
      controller.originUrl = choice.assignment.base.url;
      controller.origin = unwrap(claimOriginKey(git))!;
      controller.delivery = seed.generation;
      Object.assign(f.request, request);
      f.authority.read = pairedRegistry(registry, request.spec, controller, registryRunner);
      f.world.board = async () => ({ ok: true, value: inputs });
      f.world.projectShip = () => null;
      f.world.checkout = async board => workerCheckout(cwd, registryRunner, choice, controller.installation, board);
      const result = await f.pass();
      if (!result.ok) throw Error(result.reason);
      expect(result.value).toMatchObject({ kind: "question", question: expect.stringContaining("Delivery check only") });
      expect(f.calls).toBeEmpty();
      expect(refs()).toBe(registered);
      expect(readdirSync(stateDirIn(common, "crew"))).toEqual(["run-alpha.md"]);
      const marker = join(choice.assignment.base.url, "spec-driven-worker-trial");
      unlinkSync(marker);
      writeFileSync(marker, seed.generation);
      expect(project.current()).toBeFalse();
      expect(attempts).toEqual([]);
    } finally { tree.cleanup(); rmSync(root, { recursive: true, force: true }); }
  }, 30_000);
}
