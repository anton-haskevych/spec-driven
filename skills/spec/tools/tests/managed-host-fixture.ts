import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { AsyncRunner, Runner } from "../core/run";
import { runManagedStatus } from "../commands/managed-status";
import { dispatchClaude } from "../runtime/claude/published-status";
import { parseObservationInvocation } from "../runtime/codex/invocation";
import { runCodexObservation } from "../runtime/codex/observe";
import { probeCodex } from "../runtime/codex/probe";
import type { ReadOnlyRpc } from "../runtime/codex/transport";
import { legacyClaudeRef } from "../sessions/own";
import { nativeThread } from "./codex-fixture";

export function nativeHosts(cwd: string, claudeHome: string, isolatedRunner: Runner, isolatedAsyncRunner: AsyncRunner) {
  const state = {
    prLists: new Set<string>(), reads: 0, closed: 0, processes: true, newHolder: false, socketPath: "/fixture/control.sock",
    threads: ["same"], cwd, common: "", env: {} as Record<string, string>,
  };
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "ps") {
      if (!state.processes) return { code: 1, stdout: "", stderr: "failed" };
      return { code: 0, stdout: argv[2] === "ppid=" ? "123456" : "123456 Thu Oct  1 22:53:33 2026\n", stderr: "" };
    }
    if (state.newHolder && argv.includes("GIT_AUTHOR_IDENT")) return { code: 0, stdout: "Someone else <other@local>", stderr: "" };
    if (state.common && argv[0] === "git") {
      return isolatedRunner.run(argv, { ...options, env: { ...options?.env, GIT_COMMON_DIR: state.common } });
    }
    return isolatedRunner.run(argv, options);
  } };
  const asyncRunner: AsyncRunner = { async run(argv, options) {
    if (argv.join(" ") === "codex app-server daemon version") return { code: 0, stderr: "", stdout: JSON.stringify({
      status: "running", appServerVersion: "0.177.1", cliVersion: "0.177.1", socketPath: state.socketPath,
    }) };
    if (argv[0] === "gh") {
      if (argv[1] === "pr" && argv[2] === "list") state.prLists.add(argv[argv.indexOf("--state") + 1]!);
      return { code: 1, stdout: "", stderr: "GitHub unavailable" };
    }
    return isolatedAsyncRunner.run(argv, options);
  } };
  const rpc: ReadOnlyRpc = {
    async request(method, params) {
      if (method === "thread/loaded/list") {
        state.reads++;
        return { ok: true, value: { data: state.threads, nextCursor: null } };
      }
      if (method !== "thread/read") throw new Error("unexpected request");
      return { ok: true, value: nativeThread(String(params.threadId), state.cwd) };
    },
    close() { state.closed++; },
  };
  const connect = async () => ({ ok: true, value: rpc } as const);
  const startDirs = () => new Map([[123456, claudeHome]]);
  return { state, deps: { runner, asyncRunner, env: state.env, claudeHome, startDirs, connect } };
}


type Hosts = ReturnType<typeof nativeHosts> & { cwd: string };

export async function codexPublished(repo: TestRepo, author: WorkingCopy, progress: string, host: Hosts) {
  const { cwd, state, deps } = host;
  state.env.CODEX_THREAD_ID = "same";
  const head = repo.git("rev-parse", "HEAD");
  repo.write(progress, "- [ ] Phase 1 — Unsent → phases/phase-1.md\n");
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = { refs: refs(), diff: repo.git("diff") };
  const now = () => new Date().toISOString();
  const request = parseObservationInvocation([
    "--revision", "verified", "--skill", repo.root + "/skills/spec-status/SKILL.md", "--", "alpha", "phase", "1", "--published",
  ], repo.root);
  const observe = (command = request.command, afterProbe = () => {}) => runCodexObservation({ cwd, ...request, command }, {
    ...deps, now, publishedHosts: deps, assets: { root: repo.root, revision: "verified", version: "test" },
    async observe(input) {
      const result = await probeCodex(input, { runner: deps.asyncRunner, connect: deps.connect, observedAt: now() });
      afterProbe();
      return result;
    },
  });
  const result = await observe();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toContain("Workflow: project-observation");
  expect(result.value).toContain("origin/main at " + head.slice(0, 12));
  expect(result.value).toContain("1 — Published");
  expect(result.value).not.toContain("Unsent");
  expect(state.prLists.size).toBe(0);
  expect(await observe(["status", "alpha", "--local"])).toMatchObject({ ok: true, value: expect.stringContaining("Unsent") });
  expect((await observe(request.command, () => { state.common = join(author.dir, ".git"); })).ok).toBeFalse();
  state.common = "";
  state.threads.push("other");
  expect((await observe(request.command, () => { state.env.CODEX_THREAD_ID = "other"; })).ok).toBeFalse();
  state.env.CODEX_THREAD_ID = "same";
  expect((await observe(request.command, () => { state.socketPath = "/changed.sock"; })).ok).toBeFalse();
  expect({ refs: refs(), diff: repo.git("diff") }).toEqual(before);
}

export async function claudePublished(repo: TestRepo, progress: string, host: Hosts) {
  const { cwd, state, deps } = host;
  const common = realpathSync(join(cwd, ".git"));
  const args = ["context", "status alpha phase 1 --published\n"];
  const observe = () => dispatchClaude(cwd, args, async () => "unexpected legacy fallback",
    (dir, runtime, target) => runManagedStatus(dir, runtime, target, { own: legacyClaudeRef("same"), common, deps }));
  repo.write(progress, "- [ ] Phase 1 — Unsent → phases/phase-1.md\n");
  const snapshot = () => ({ refs: repo.git("--git-dir", repo.origin, "show-ref"), diff: repo.git("diff") });
  const before = snapshot();
  const result = await observe();
  expect(result).toContain("Read only · origin/main at " + repo.git("rev-parse", "HEAD").slice(0, 12));
  expect(result).toContain("1 — Published");
  expect(result).not.toContain("Unsent");
  expect(state.prLists.size).toBe(0);
  state.processes = false;
  await expect(observe()).rejects.toThrow("published status refused");
  expect(snapshot()).toEqual(before);
}

export async function featurePublished(repo: TestRepo, author: WorkingCopy, checkout: WorkingCopy, feature: string, progress: string, published: string, host: Hosts) {
  checkout.git("branch", "preserve");
  checkout.git("config", "--add", "remote.origin.fetch", "+refs/heads/" + feature + ":refs/heads/preserve");
  const { cwd, deps } = host;
  const observe = (spec: string) => runManagedStatus(cwd, "claude", { spec, phase: "2" }, {
    own: legacyClaudeRef("same"), common: realpathSync(join(cwd, ".git")), deps,
  });
  const snapshot = () => ({
    refs: checkout.git("show-ref"), remote: repo.git("--git-dir", repo.origin, "show-ref"),
    head: checkout.git("rev-parse", "HEAD"), diff: checkout.git("diff"),
  });
  for (const name of ["alpha", "beta"]) {
    const dir = "docs/specs/" + name;
    author.write(dir + "/CLAUDE.md", "# " + name);
    author.write(dir + "/progress.md", "- [ ] Phase 2 — New on origin → phases/phase-2.md\n");
    author.write(dir + "/phases/phase-2.md", "## Deliverables\n- [ ] New task\n");
  }
  author.commitAll("publish beta and alpha phase 2");
  author.git("push", "origin", feature);
  const head = author.git("rev-parse", "HEAD");
  const stale = snapshot();
  const beta = await observe("beta");
  if (!beta.ok) throw Error(beta.reason);
  expect(beta.value).toContain("origin/" + feature + " at " + head.slice(0, 12));
  expect(beta.value).toContain("2 — New on origin");
  expect(snapshot()).toEqual(stale);

  checkout.git("merge", "--ff-only", head);
  checkout.write(progress, published);
  checkout.commitAll("locally remove phase 2");
  checkout.write(progress, "Unsent edit");
  const ahead = snapshot();
  const alpha = await observe("alpha");
  if (!alpha.ok) throw Error(alpha.reason);
  expect(alpha.value).toContain("origin/" + feature + " at " + head.slice(0, 12));
  expect(alpha.value).toContain("2 — New on origin");
  expect(snapshot()).toEqual(ahead);
}
