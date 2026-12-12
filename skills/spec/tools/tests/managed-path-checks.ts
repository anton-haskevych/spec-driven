import { expect, test } from "bun:test";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { managedClaude } from "../runtime/claude/managed";
import { sessionKey } from "../runtime/identity";
import { allocateFreshWorkspace } from "../sessions/fresh-workspace";
import { legacyClaudeRef } from "../sessions/own";
import { managedPlace, managedPrune } from "../trees/managed-effects";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import { liveSession } from "./factories";
import type { TestRepo } from "./git-repo";
import { runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";

type Fixture = { repo: TestRepo; project: string; target: ManagedTarget; deps: ManagedTreeDeps };

function observed({ repo, project, deps }: Fixture, field: string, path: string, native: boolean): ManagedTreeDeps {
  const ref = legacyClaudeRef("other");
  const session = liveSession({ sessionId: ref.id, cwd: field === "cwd" ? path : project, status: "busy",
    pid: 1001, procStart: "Thu Oct  1 22:53:33 2020" });
  const start = field === "start" ? path : project;
  repo.write("sessions/1001.json", JSON.stringify(session));
  const runner = stubRunner([[["ps", "-o", "pid=,lstart="], { stdout: session.pid + " " + session.procStart + "\n" }]]);
  const read = async () => {
    const result = await deps.read();
    if (!result.ok) return result;
    const { snapshot, startDirs } = result.value;
    const paths = native ? managedClaude({ claudeHome: repo.dir, runner, startDirs: () => new Map([[session.pid, start]]) }, false) : undefined;
    if (paths && !paths.ok) return paths;
    const other = paths ? await paths.value.reader.read("now") : {
      sessions: [runtimeSession(ref, { cwd: session.cwd })], coverage: [{ source: ref.source, state: "complete" as const }],
    };
    const observed = { coverage: [...snapshot.coverage, ...other.coverage], sessions: [...snapshot.sessions, ...other.sessions] };
    const dirs = new Map([...startDirs, ...(paths?.value.startDirs ?? new Map([[sessionKey(ref), start]]))]);
    return { ok: true, value: { ...result.value, snapshot: observed, startDirs: dirs } } as const;
  };
  return { ...deps, sources: [...deps.sources, ref.source], read, refreshSessions: read };
}

function packedCreationChecks(setup: () => Fixture) {
  test.each([
    { existing: "ALPHA-PR-B", group: "b", checkedOut: true, collision: true },
    { existing: "alpha-pr-ß", group: "ss", checkedOut: true, collision: true },
    { existing: "alpha-pr-K", group: "k", checkedOut: false, collision: true },
    { existing: "alpha-pr-b2", group: "b", checkedOut: true, collision: false },
  ])("fresh creation checks packed refs before reserving a path %j", async ({ existing, group, checkedOut, collision }) => {
    const { repo, target, project, deps } = setup();
    const ref = "feat/" + existing;
    const other = repo.addWorktree("other", ref);
    other.write("other", "unpublished work");
    other.commitAll("other work");
    const original = other.git("rev-parse", "HEAD");
    if (!checkedOut) repo.git("worktree", "remove", other.dir);
    repo.git("pack-refs", "--all");
    expect(existsSync(join(project, ".git", "refs", "heads", ref))).toBeFalse();
    const branch = "feat/alpha-pr-" + group;
    const scope = { common: join(project, ".git"), path: target.path + "-new", branch, generation: "fixture" };
    const fresh = allocateFreshWorkspace(scope, new Map());
    const result = await managedPlace(project, { ...target, path: fresh.path, branch, action: "create" }, deps, fresh.reserve);
    if (collision) {
      expect(result).toEqual({ ok: false, reason: "local branch may exist" });
      expect(existsSync(fresh.path)).toBeFalse();
    } else {
      if (!result.ok) throw Error(result.reason);
      expect(existsSync(result.value)).toBeTrue();
      expect(repo.git("-C", result.value, "branch", "--show-current")).toBe(branch);
    }
    expect(repo.git("rev-parse", "refs/heads/" + ref)).toBe(original);
    if (checkedOut) {
      expect(other.git("rev-parse", "HEAD")).toBe(original);
      expect(other.git("status", "--porcelain")).toBe("");
    }
  }, 20_000);
}

function packedUseChecks(setup: () => Fixture) {
  test.each(["linked", "unlinked"])("packed twins block reuse and prune with a %s sibling", async (state) => {
    const { repo, target, project, deps } = setup();
    const sibling = "feat/ALPHA";
    repo.git("pack-refs", "--all");
    const other = repo.addWorktree("other", sibling);
    other.write("unpublished", "keep this work");
    other.commitAll("unpublished work");
    const tip = other.git("rev-parse", "HEAD");
    if (state === "unlinked") repo.git("worktree", "remove", other.dir);
    repo.git("pack-refs", "--all");
    const log = repo.git("reflog", "show", "refs/heads/" + sibling);
    expect(log).toContain("unpublished work");
    expect(repo.git("rev-parse", target.branch)).toBe(target.head);
    const reuse = await managedPlace(project, { ...target, action: "reuse" }, deps);
    const prune = await managedPrune(project, { ...target, evidence: "in origin/main" }, deps);
    expect([reuse.ok, prune.ok]).toEqual([false, false]);
    expect(existsSync(target.path)).toBeTrue();
    expect(repo.git("rev-parse", target.branch)).toBe(target.head);
    expect(repo.git("rev-parse", sibling)).toBe(tip);
    expect(repo.git("reflog", "show", "refs/heads/" + sibling)).toBe(log);
    if (state === "linked") expect(other.git("status", "--porcelain")).toBe("");
  }, 20_000);

  test("a packed twin appearing after removal preserves both refs and their reflogs", async () => {
    const { repo, target, project, deps } = setup();
    const sibling = "feat/ALPHA";
    repo.git("pack-refs", "--all");
    const result = await managedPrune(project, { ...target, evidence: "in origin/main" }, deps, () => {
      repo.git("branch", sibling, "main");
      repo.git("pack-refs", "--all");
    });
    expect(result).toMatchObject({ ok: true, value: { protected: true, branchKept: expect.any(String) } });
    expect(existsSync(target.path)).toBeFalse();
    expect(repo.git("rev-parse", target.branch)).toBe(target.head);
    expect(repo.git("rev-parse", sibling)).toBe(repo.git("rev-parse", "main"));
    expect(repo.git("reflog", "show", "refs/heads/" + sibling)).toContain("Created from main");
    expect(repo.git("reflog", "show", "refs/heads/" + target.branch)).toContain("commit: work");
  }, 20_000);
}

function physicalDirectoryChecks(setup: () => Fixture) {
  test.each(["cwd", "start"])("physical %s traversal protects occupied and unresolved workspaces", async (field) => {
    const fixture = setup();
    const { repo, target, project } = fixture;
    const alias = join(repo.root, "alias");
    const child = join(target.path, "child");
    mkdirSync(child);
    symlinkSync(child, alias);
    const request = { ...target, evidence: "in origin/main" } as const;
    for (const native of [true, false]) {
      for (const path of [alias + "/..", child + "/.."]) {
        expect(await managedPrune(project, request, observed(fixture, field, path, native)))
          .toMatchObject({ ok: false, reason: "session occupies this workspace" });
      }
      for (const path of [alias + "/missing/..", project + "/missing/..", project + "/sessions/1001.json", "."]) {
        expect((await managedPrune(project, request, observed(fixture, field, path, native))).ok).toBeFalse();
      }
    }
    expect(existsSync(target.path)).toBeTrue();
    expect(repo.git("rev-parse", target.branch)).toBe(target.head);
    const safe = observed(fixture, field, project + "/sessions/..", true);
    expect((await managedPlace(project, { ...target, action: "reuse" }, safe)).ok).toBeTrue();
  }, 20_000);
}

export function managedPathChecks(setup: () => Fixture) {
  packedCreationChecks(setup);
  packedUseChecks(setup);
  physicalDirectoryChecks(setup);

  test("a branch renamed only in case after removal keeps its ref", async () => {
    const { repo, target, project, deps } = setup();
    const branch = target.branch.toUpperCase();
    const result = await managedPrune(project, { ...target, evidence: "in origin/main" }, deps, () => {
      repo.git("branch", "-m", target.branch, "temporary");
      repo.git("branch", "-m", "temporary", branch);
    });
    expect(result).toMatchObject({ ok: true, value: { protected: true } });
    expect(repo.git("rev-parse", "refs/heads/" + branch)).toBe(target.head);
  }, 20_000);

  test.each(["case", "unrelated"])("branch deletion checks a late %s checkout by physical ref", async (kind) => {
    const { repo, target, project, deps } = setup();
    const other = join(repo.root, "other");
    const branch = kind === "case" ? target.branch.toUpperCase() : target.branch + "-other";
    const alias = existsSync(join(project, ".git", "refs", "heads", branch));
    const removed = await managedPrune(project, { ...target, evidence: "in origin/main" }, deps, () => {
      if (!alias) repo.git("branch", branch, target.head);
      repo.git("worktree", "add", "-q", other, branch);
    });
    expect(repo.git("-C", other, "rev-parse", "HEAD")).toBe(target.head);
    if (alias) expect(removed).toMatchObject({ ok: true, value: { protected: true, branchKept: expect.any(String) } });
    else expect(removed).toEqual({ ok: true, value: { path: target.path, branch: target.branch } });
  }, 20_000);
}
