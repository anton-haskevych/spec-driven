import { expect, test } from "bun:test";
import { existsSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { sessionKey } from "../runtime/identity";
import { allocateFreshWorkspace, freshWorkspaceProof } from "../sessions/fresh-workspace";
import { legacyClaudeRef } from "../sessions/own";
import { managedPlace, managedPrune } from "../trees/managed-effects";
import type { ManagedTarget, ManagedTreeDeps, ManagedTreeObservation } from "../trees/managed-state";
import { runtimeSession } from "./runtime-claim-factories";

type Fixture = { project: string; target: ManagedTarget; deps: ManagedTreeDeps };
const ref = legacyClaudeRef("old");
const start = { pid: 1001, procStart: "Thu Oct  1 22:53:33 2020" };
const claudeProcesses = new Map([[sessionKey(ref), start]]);

function withClaude(fixture: Fixture, proof?: ReturnType<typeof freshWorkspaceProof>, late?: "resume" | "alias") {
  const { project, deps, target } = fixture;
  function observed(plan: Pick<ManagedTreeObservation, "snapshot" | "startDirs">, refresh: boolean) {
    const cwd = refresh && late === "alias" ? target.path + "-alias" : project;
    const session = runtimeSession(ref, { cwd });
    const snapshot = {
      coverage: [...plan.snapshot.coverage, { source: ref.source, state: "complete" as const }],
      sessions: [...plan.snapshot.sessions, session],
    };
    const processes = refresh && late === "resume" ? new Map([[sessionKey(ref), { ...start, pid: 1002 }]]) : claudeProcesses;
    const dirs = new Map<string, string>();
    for (const [key, dir] of plan.startDirs) if (dir) dirs.set(key, dir);
    const startDirs = proof?.directories({ snapshot, startDirs: dirs, claudeProcesses: processes }) ?? dirs;
    return { snapshot, startDirs };
  }
  return {
    ...deps, sources: [...deps.sources, ref.source],
    verifyWriter(lease) {
      const checked = deps.verifyWriter(lease);
      return checked.ok && proof ? proof.verify() : checked;
    },
    async read() {
      const plan = await deps.read();
      return plan.ok ? { ok: true, value: { ...plan.value, ...observed(plan.value, false) } } : plan;
    },
    async refreshSessions() {
      const plan = await deps.refreshSessions();
      return plan.ok ? { ok: true, value: observed(plan.value, true) } : plan;
    },
  } satisfies ManagedTreeDeps;
}

function prepare(fixture: Fixture) {
  const { project, target } = fixture;
  const scope = { common: join(project, ".git"), path: target.path + "-b", branch: "feat/alpha-pr-b", generation: "fixture" };
  const fresh = allocateFreshWorkspace(scope, claudeProcesses);
  const tree = { ...target, ...scope, path: fresh.path, action: "create" as const };
  return { tree, reserve: fresh.reserve, prefix: scope.path + "-fresh-" };
}

async function created(fixture: Fixture) {
  const { tree, reserve, prefix } = prepare(fixture);
  const result = await managedPlace(fixture.project, tree, withClaude(fixture), reserve);
  if (!result.ok) throw Error(result.reason);
  expect(existsSync(tree.path)).toBeFalse();
  expect(result.value).toStartWith(prefix);
  return { ...fixture, target: { ...tree, path: result.value } };
}

export function freshWorkspaceChecks(setup: () => Fixture) {
  test("a changed writer after staging refuses publication and branch creation", async () => {
    const fixture = setup();
    const { project, deps } = fixture;
    const { tree, reserve } = prepare(fixture);
    const changed = { ok: false, reason: "writer changed" } as const;
    const result = await managedPlace(project, tree, {
      ...withClaude(fixture),
      verifyWriter: (lease) => existsSync(tree.path) ? changed : deps.verifyWriter(lease),
    }, reserve);
    expect(result).toEqual(changed);
    expect(existsSync(tree.path)).toBeFalse();
    expect(gitAt(project, deps.runner).run(["show-ref", "--verify", "--quiet", "refs/heads/" + tree.branch]).code).toBe(1);
  }, 20_000);

  test("a fresh Git worktree protects late resumes and occupied aliases, then permits reuse by the original process set", async () => {
    const fixture = await created(setup());
    const { project, target } = fixture;
    symlinkSync(target.path, target.path + "-alias");
    for (const late of ["resume", "alias", undefined] as const) {
      const deps = withClaude(fixture, freshWorkspaceProof(target), late);
      const reuse = await managedPlace(project, { ...target, action: "reuse" }, deps);
      if (late === "resume") expect(reuse).toEqual({ ok: false, reason: "session start directory unknown" });
      else if (late === "alias") expect(reuse).toEqual({ ok: false, reason: "session occupies this workspace" });
      else expect(reuse).toEqual({ ok: true, value: target.path });
    }
  }, 20_000);

  test("receipt retires with the verified checkout, preserving the independent branch deletion checks", async () => {
    const fixture = await created(setup());
    const { project, deps, target } = fixture;
    const git = gitAt(target.path, deps.runner);
    expect(git.out(["commit", "--allow-empty", "-m", "work"]).ok).toBeTrue();
    expect(git.out(["push", "origin", "HEAD:main"]).ok).toBeTrue();
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok) throw Error(head.reason);
    const request = { ...target, head: head.value, base: { ...target.base, head: head.value }, evidence: "in origin/main" } as const;
    const proof = freshWorkspaceProof(request);
    const removed = await managedPrune(project, request, withClaude(fixture, proof), proof.didRemove);
    expect(removed).toEqual({ ok: true, value: { path: target.path, branch: target.branch } });
    expect(existsSync(target.path)).toBeFalse();
  }, 20_000);
}
