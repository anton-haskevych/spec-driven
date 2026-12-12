import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { finishHandoff, managedHandoff, reconcileHandoff, type HandoffDeps, type HandoffRequest } from "../commands/managed-handoff";
import { managedOwnership } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { serializeDoc } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath, take, target } from "./claims-managed-fixture";
import { sessionDoc } from "./record-factories";

export interface Scenario {
  dir: string;
  input: HandoffRequest;
  deps: HandoffDeps;
}

interface Repo {
  origin: string;
  git(...args: string[]): string;
}

const timeout = 60_000;
const ref = claimRef(target.spec, target.phase);

export function register({ dir, deps, input }: Scenario, title: string) {
  const port = gitRecordPort(gitAt(dir, deps.runner));
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") throw Error("missing board");
  const path = sessionDocPath(deps.own);
  const doc = sessionDoc({
    ref: deps.own, host: deps.holder.host, who: deps.holder.user, tree: basename(dir), title,
    spec: input.spec, branch: input.expected.local?.claim.branch, lastWriteAt: "2026-09-01T00:00:00Z",
  });
  const commit = port.commit(tip, [{ path, text: serializeDoc(doc) }], title);
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, tip).kind).toBe("pushed");
  return commit.value;
}

async function interrupted(repo: Repo, setup: Scenario) {
  const { dir, input, deps } = setup;
  const board = register(setup, "original");
  const failed = await managedHandoff(dir, input, {
    ...deps, async endSession() { return { ok: false, reason: "lost reply" }; },
  });
  expect(failed).toMatchObject({ ok: false, reason: expect.stringContaining("claim released") });
  expect(repo.git("ls-remote", "--refs", "origin", ref)).toBe("");
  expect(existsSync(join(dir, claimPath))).toBeFalse();
  if (!failed.recovery) throw Error("missing recovery");
  expect(failed.recovery.board).toBe(board);
  const pushes: string[][] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[1] === "push") pushes.push([...argv]);
    return deps.runner.run(argv, options);
  } };
  return { dir, recovery: failed.recovery, deps: { ...deps, runner }, pushes };
}

export function handoffRecoveryChecks<T extends Repo>(repo: () => T, runner: Runner,
  setup: (repo: T, runner: Runner, docs: HandoffRequest["docs"], joined: boolean) => Promise<Scenario>) {
  describe("handoff recovery", () => {
    test("a failed session end after release retries only the owned registration, once", async () => {
      const r = repo();
      const { dir, recovery, deps, pushes } = await interrupted(r, await setup(r, runner, "main", true));
      const remote = (...args: string[]) => r.git("--git-dir", r.origin, ...args);
      expect(await reconcileHandoff(dir, recovery, deps)).toEqual({ ok: true, value: { kind: "registered" } });
      expect(pushes).toEqual([]);
      const ended = await finishHandoff(dir, recovery, deps);
      expect(ended).toMatchObject({ ok: true, value: { kind: "unopened" } });
      expect(await finishHandoff(dir, recovery, deps)).toEqual(ended);
      expect(pushes.length).toBe(1);
      expect(pushes[0]).toContain("--force-with-lease=" + RECORD_REF + ":" + recovery.board);
      expect(remote("diff", "--name-status", String(recovery.board), RECORD_REF)).toBe("D\t" + sessionDocPath(deps.own));
      expect(remote("rev-parse", "main")).toBe(recovery.main);
      expect(remote("rev-parse", "feat/alpha")).toBe(recovery.request.head);
    }, timeout);

    test("an interrupted end with no board registration is already complete", async () => {
      const r = repo();
      const { dir, input, deps } = await setup(r, runner, "branch", false);
      const failed = await managedHandoff(dir, input, { ...deps, async endSession() { throw Error("lost"); } });
      if (!failed.recovery) throw Error("missing recovery");
      expect(await reconcileHandoff(dir, failed.recovery, deps)).toMatchObject({ ok: true, value: { kind: "ended" } });
      expect(r.git("ls-remote", "origin", RECORD_REF)).toBe("");
    }, timeout);

    test("a newer registration at the same path survives an end race", async () => {
      const r = repo();
      const scenario = await setup(r, runner, "branch", true);
      const { dir, recovery, deps } = await interrupted(r, scenario);
      let replaced = "";
      const racing: Runner = { run(argv, options) {
        if (argv[1] === "push") replaced = register(scenario, "newer");
        return runner.run(argv, options);
      } };
      expect((await finishHandoff(dir, recovery, { ...deps, runner: racing })).ok).toBeFalse();
      expect(replaced).not.toBe("");
      expect((await finishHandoff(dir, recovery, deps)).ok).toBeFalse();
      expect(r.git("--git-dir", r.origin, "rev-parse", RECORD_REF)).toBe(replaced);
    }, timeout);

    test("a new claim blocks session removal", async () => {
      const r = repo();
      const scenario = await setup(r, runner, "branch", true);
      const { dir, recovery, deps, pushes } = await interrupted(r, scenario);
      expect(await managedOwnership(dir, take, scenario.deps)).toEqual({ ok: true, value: "taken" });
      const claim = r.git("ls-remote", "--refs", "origin", ref);
      expect((await finishHandoff(dir, recovery, deps)).ok).toBeFalse();
      expect(r.git("ls-remote", "--refs", "origin", ref)).toBe(claim);
      expect(pushes).toEqual([]);
    }, timeout);

    test("a moved default branch or changed origin blocks session removal", async () => {
      const r = repo();
      const { dir, recovery, deps, pushes } = await interrupted(r, await setup(r, runner, "branch", true));
      r.git("push", "-q", "origin", "HEAD:refs/heads/main");
      expect(await finishHandoff(dir, recovery, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("refs changed") });
      r.git("remote", "set-url", "--push", "origin", join(dir, "different.git"));
      expect(await finishHandoff(dir, recovery, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("origin") });
      expect(pushes).toEqual([]);
    }, timeout);

    test("lost acknowledgement after the end push cannot trigger a second push", async () => {
      const r = repo();
      const { dir, recovery, deps, pushes } = await interrupted(r, await setup(r, runner, "branch", true));
      const lost: Runner = { run(argv, options) {
        const result = deps.runner.run(argv, options);
        return argv[1] === "push" ? { ...result, code: 1, stdout: "", stderr: "lost reply" } : result;
      } };
      expect((await finishHandoff(dir, recovery, { ...deps, runner: lost })).ok).toBeFalse();
      expect(await reconcileHandoff(dir, recovery, deps)).toMatchObject({ ok: true, value: { kind: "ended" } });
      expect((await finishHandoff(dir, recovery, deps)).ok).toBeTrue();
      expect(pushes.length).toBe(1);
    }, timeout);

    test("queued work during the final check blocks session removal", async () => {
      const r = repo();
      const { dir, recovery, deps, pushes } = await interrupted(r, await setup(r, runner, "branch", true));
      let queued = false;
      const intercept: Runner = { run(argv, options) {
        const result = deps.runner.run(argv, options);
        if (!queued && argv[1] === "ls-remote" && argv.includes("--symref") && argv.includes(ref)) {
          queued = true;
          queueIntent(outboxDir(join(dir, ".git")), { session: "earlier", command: "field", args: { spec: "alpha" } }, new Date());
        }
        return result;
      } };
      expect(await finishHandoff(dir, recovery, { ...deps, runner: intercept })).toMatchObject({
        ok: false, reason: expect.stringContaining("queued"),
      });
      expect(queued).toBeTrue();
      expect(pushes).toEqual([]);
    }, timeout);
  });
}
