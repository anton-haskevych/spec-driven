import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { gitAt } from "../core/git";
import { planManagedLaunch } from "../launch/managed";
import { readPlans } from "../plan/read-plans";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { planCodexLaunch } from "../runtime/codex/launch";
import { sessionKey } from "../runtime/identity";
import { verifyManagedReuse } from "../trees/managed-effects";
import { managedTerminalCases } from "./managed-terminal-cases";
import { interactiveAdapterCases } from "./interactive-adapter-cases";
import { continuationEntryCases } from "./continuation-entry-cases";
import { continuationPrCases } from "./continuation-pr-cases";
import { interactiveRequestCases } from "./interactive-request-cases";
import { numberedMenuCases } from "./numbered-menu-cases";
import { selectedLaunchCases } from "./selected-launch-cases";
import { terminalProofCases } from "./terminal-proof-cases";
import { interactiveReceiverCases } from "./interactive-receiver-cases";
import { managedFixture, managedTreeDeps, type ChangeObservation } from "./managed-tree-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

continuationEntryCases(repoWithOrigin, isolatedRunner);
continuationPrCases(repoWithOrigin, isolatedRunner);
interactiveRequestCases(repoWithOrigin, isolatedRunner);
numberedMenuCases(repoWithOrigin, isolatedRunner);
selectedLaunchCases(repoWithOrigin, isolatedRunner);

describe("managed interactive launch planning", () => {
  let repo: TestRepo;
  let fixture: ReturnType<typeof managedFixture>;
  const branch = "feat/alpha-pr-a";
  const file = "docs/specs/alpha/phases/phase-1.md";
  const root = "/plugin";
  const revision = "sha256:" + "a".repeat(64);
  const installation = { source: claimant.source, root, revision, skill: root + "/skills/spec/SKILL.md", version: "2.0.0" };

  beforeAll(() => {
    repo = repoWithOrigin("interactive-launch-");
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — First → `phases/phase-1.md`\n");
    repo.write(file, "---\npr: A\n---\n- [ ] item\n");
    repo.commitAll("phase one");
    fixture = managedFixture(repo, branch);
  });
  beforeEach(() => {
    fixture.snapshot.restore();
    symlinkSync(fixture.target.path, join(repo.root, "alias"));
  });
  afterAll(() => fixture.snapshot.cleanup());

  function workspace(change?: ChangeObservation) {
    return managedTreeDeps(fixture.project, repo.root, isolatedRunner, (observed, n) => {
      const plans = readPlans(gitAt(repo.dir, isolatedRunner), { fetch: false, now: new Date() });
      const state = plans.state({ name: "alpha", dir: join(repo.dir, "docs/specs/alpha") });
      return { baseStates: new Map([["alpha", state]]), ...change?.(observed, n) };
    });
  }

  managedTerminalCases(() => ({ project: fixture.project, target: fixture.target, workspace: workspace() }));
  interactiveAdapterCases(() => ({ ...fixture, workspace: workspace(), alias: join(repo.root, "alias") }));
  terminalProofCases(() => ({ ...fixture, workspace: workspace(), alias: join(repo.root, "alias") }));
  interactiveReceiverCases(() => ({ ...fixture, workspace: workspace() }));

  function plan(change?: ChangeObservation, target = fixture.target, duringInspection?: () => void) {
    const input = { args: ["execute", "alpha", "phase-1"], cwd: join(repo.root, "alias"), source: claimant.source,
      commit: target.head, root, revision };
    return planManagedLaunch(fixture.project, input, target, {
      workspace: workspace(change), verifyManagedReuse, plan: planCodexLaunch, inspectInstallation: () => {
        duringInspection?.();
        return { ok: true, value: installation };
      },
    });
  }

  test("switching the checkout at the same commit during installation verification invalidates placement", async () => {
    const result = await plan(undefined, undefined, () => fixture.linked.git("switch", "-c", "different"));
    expect(result.ok).toBeFalse();
  });

  test("resolves the actual checkout and returns only a plan after releasing the lease", async () => {
    const lock = join(repo.dir, ".git/spec-board/workspace.lock");
    let observed = false;
    const planned = await plan(() => {
      observed = existsSync(lock);
      return {};
    });
    expect(planned).toMatchObject({ ok: true, value: { kind: "thread-plan", start: { cwd: fixture.target.path },
      target: { branch, group: "A", phase: "1" } } });
    expect(observed).toBeTrue();
    expect(existsSync(lock)).toBeFalse();
  });

  test("a namesake on another source occupies an aliased nested cwd or start directory even when idle", async () => {
    const ref = { source: otherCodexSource, id: claimant.id };
    const nested = join(repo.root, "alias/docs");
    for (const [cwd, start] of [[nested, null], [fixture.project, nested]] as const) {
      const result = await plan(({ snapshot, startDirs }) => ({
        snapshot: { ...snapshot, sessions: [...snapshot.sessions, runtimeSession(ref, { cwd })] },
        startDirs: new Map(startDirs).set(sessionKey(ref), start),
      }));
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
    }
  });

  test("a committed checkout regroup cannot launch against a different published group", async () => {
    fixture.linked.write(file, "---\npr: B\n---\n- [ ] item\n");
    fixture.linked.commitAll("regroup locally");
    const head = fixture.linked.git("rev-parse", "HEAD");
    expect((await plan(undefined, { ...fixture.target, head })).ok).toBeFalse();
  });

  test("stale phase evidence from the workspace reader cannot qualify the branch", async () => {
    const result = await plan(({ baseStates }) => ({ baseStates }));
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("grouping disagree") });
  });

  test("an ignored index change cannot pass a clean status check", async () => {
    fixture.linked.git("update-index", "--assume-unchanged", "tracked");
    fixture.linked.write("tracked", "hidden edit");
    expect(fixture.linked.git("status", "--porcelain")).toBe("");
    expect((await plan()).ok).toBeFalse();
  });

  test("a newly published board regroup supersedes both matching frozen files", async () => {
    const record = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!record) throw Error("missing fixture origin");
    const docs = joinedDocs("alpha", [phaseDoc({ pr: "B" })]);
    const edits = Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
    const commit = record.commit({ kind: "absent" }, edits, "regroup");
    if (!commit.ok) throw Error(commit.reason);
    expect(record.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
    expect(await plan()).toMatchObject({ ok: false, reason: expect.stringContaining("assigned branch") });
  });

  test("a displaced lease cannot return a plan or delete the successor lock", async () => {
    const lock = join(repo.dir, ".git/spec-board/workspace.lock");
    const planned = await plan(() => {
      writeFileSync(lock, "replacement");
      return {};
    });
    expect(planned.ok).toBeFalse();
    expect(readFileSync(lock, "utf8")).toBe("replacement");
  });
});
