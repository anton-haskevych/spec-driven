import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { outboxDir, queueIntent } from "../record/outbox";
import { managedEnd } from "../runtime/codex/managed-end";
import { sessionDocPath } from "../sessions/session-doc";
import { register, type Scenario } from "./handoff-recovery";
import { ghPrViewJson } from "./pr-factories";

interface Repo {
  origin: string;
  git(...args: string[]): string;
}

const timeout = 60_000;
const generation = crypto.randomUUID();

export function managedEndChecks<T extends Repo>(repo: () => T, runner: Runner,
  setup: (repo: T, runner: Runner, docs: "main" | "branch", joined: boolean) => Promise<Scenario>) {
  describe("private handoff end", () => {
    test.each(["files", "joined"])("docs on branch needs no registration and reports the final verdict for %s", async (plan) => {
      const r = repo();
      const { dir, input, deps } = await setup(r, runner, "branch", plan === "joined");
      const board = () => r.git("ls-remote", "origin", RECORD_REF);
      const original = board();
      let visits = 0;
      const fresh: Runner = { run(argv, opts) {
        if (argv[0] === "gh" && ++visits > 1) return {
          code: 0, stderr: "", stdout: ghPrViewJson({ headRefName: "feat/alpha", headRefOid: input.head, number: 19 }),
        };
        return runner.run(argv, opts);
      } };
      expect(await managedEnd(dir, { action: "handoff", request: input, generation }, { ...deps, runner: fresh }))
        .toMatchObject({ ok: true, value: { kind: "pr", pr: 19 } });
      expect(board()).toBe(original);
      expect(r.git("ls-remote", "origin", claimRef(input.spec, input.phase))).toBe("");
    }, timeout);

    test("a lost release reply reconciles the unchanged mirror before ending, without another push", async () => {
      const r = repo();
      const { dir, input, deps } = await setup(r, runner, "branch", false);
      const ref = claimRef(input.spec, input.phase);
      let pushes = 0;
      const intercept: Runner = { run(argv, options) {
        const result = runner.run(argv, options);
        if (argv[1] !== "push") return result;
        pushes++;
        return argv.includes(":" + ref) ? { code: 1, stdout: "", stderr: "lost release" } : result;
      } };
      const host = { ...deps, runner: intercept };
      const failed = await managedEnd(dir, { action: "handoff", request: input, generation }, host);
      expect(failed.ok).toBeFalse();
      expect(r.git("ls-remote", "origin", ref)).toBe("");
      if (failed.ok || !failed.recovery) throw Error("missing release receipt");
      const { recovery } = failed;
      const attempt = { generation, recovery };
      const count = pushes;
      expect((await managedEnd(dir, { ...attempt, action: "reconcile-handoff" }, host)).ok).toBeFalse();
      expect((await managedEnd(dir, { ...attempt, action: "finish-handoff" }, host)).ok).toBeTrue();
      expect((await managedEnd(dir, { ...attempt, action: "finish-handoff" }, host)).ok).toBeTrue();
      expect(pushes).toBe(count);
    }, timeout);

    test.each(["sent", "unsent"])("missing end reply reconciles before retry (%s)", async (state) => {
      const applied = state === "sent";
      const r = repo();
      const scenario = await setup(r, runner, "main", true);
      const { dir, input, deps } = scenario;
      const board = register(scenario, "original");
      const pushes: string[][] = [];
      let uncertain = true;
      const intercept: Runner = { run(argv, opts) {
        if (argv[1] === "push") {
          pushes.push([...argv]);
          if (uncertain && argv.includes("--force-with-lease=" + RECORD_REF + ":" + board)) {
            uncertain = false;
            if (applied) runner.run(argv, opts);
            return { code: 1, stderr: "lost reply", stdout: "" };
          }
        }
        return runner.run(argv, opts);
      } };
      const host = { ...deps, runner: intercept };
      const first = await managedEnd(dir, { action: "handoff", request: input, generation }, host);
      if (first.ok || !first.recovery) throw Error("missing interrupted end");
      const { recovery } = first;
      const main = r.git("--git-dir", r.origin, "rev-parse", "main");
      expect(recovery).toEqual({ generation, handoff: { request: input, main, board } });
      expect(uncertain).toBeFalse();
      pushes.length = 0;
      const retry = { action: "finish-handoff", generation, recovery } as const;
      expect((await managedEnd(dir, { ...retry, generation: crypto.randomUUID() }, host)).ok).toBeFalse();
      const stale = { generation, handoff: { ...recovery.handoff, board: null } };
      expect((await managedEnd(dir, { ...retry, recovery: stale }, host)).ok).toBeFalse();
      expect(await managedEnd(dir, { ...retry, action: "reconcile-handoff" }, host))
        .toMatchObject({ ok: true, value: { kind: applied ? "ended" : "registered" } });
      expect(pushes).toEqual([]);
      const result = await managedEnd(dir, retry, host);
      expect(result).toMatchObject({ ok: true, value: { kind: "unopened" } });
      expect(await managedEnd(dir, retry, host)).toEqual(result);
      expect(pushes.length).toBe(applied ? 0 : 1);
      expect(r.git("--git-dir", r.origin, "diff", "--name-status", board, RECORD_REF)).toBe("D\t" + sessionDocPath(deps.own));
    }, timeout);

    test.each(["replacement", "queued"])("first end withholds close on %s after release", async (event) => {
      const r = repo();
      const scenario = await setup(r, runner, "main", true);
      const { dir, input, deps } = scenario;
      const board = register(scenario, "original");
      let observed = "";
      const intercept: Runner = { run(argv, opts) {
        const reply = runner.run(argv, opts);
        if (!observed && argv[1] === "ls-remote" && argv.includes("--symref") &&
          argv.includes(claimRef(input.spec, input.phase)) && argv.includes("refs/heads/feat/alpha")) {
          if (event === "replacement") observed = register(scenario, "replacement");
          else {
            queueIntent(outboxDir(join(dir, ".git")), { session: "earlier", command: "field", args: { spec: input.spec } }, new Date());
            observed = board;
          }
        }
        return reply;
      } };
      const first = await managedEnd(dir, { action: "handoff", request: input, generation }, { ...deps, runner: intercept });
      expect(first).toMatchObject({ ok: false, recovery: { generation, handoff: { board } } });
      expect(observed).not.toBe("");
      expect(r.git("--git-dir", r.origin, "rev-parse", RECORD_REF)).toBe(observed);
    }, timeout);

    test("work queued during the end push withholds the verdict after an acknowledged removal", async () => {
      const r = repo();
      const scenario = await setup(r, runner, "main", true);
      const { dir, input, deps } = scenario;
      const board = register(scenario, "original");
      const intercept: Runner = { run(argv, opts) {
        const reply = runner.run(argv, opts);
        if (argv[1] === "push" && argv.includes("--force-with-lease=" + RECORD_REF + ":" + board)) {
          queueIntent(outboxDir(join(dir, ".git")), { session: "earlier", command: "field", args: { spec: input.spec } }, new Date());
        }
        return reply;
      } };
      const result = await managedEnd(dir, { action: "handoff", request: input, generation }, { ...deps, runner: intercept });
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("queued"), recovery: { generation } });
      expect(r.git("--git-dir", r.origin, "diff", "--name-status", board, RECORD_REF)).toBe("D\t" + sessionDocPath(deps.own));
    }, timeout);
  });
}
