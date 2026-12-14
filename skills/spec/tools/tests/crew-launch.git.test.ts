import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { SETTINGS_FILE } from "../playbook/settings";
import { newRunFile, parseRunFile } from "../crew/run-state";
import type { Placement } from "../trees/place";
import { claudeAnd, crewDeps } from "./crew-deps";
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

const BACKGROUNDED = readFileSync(join(import.meta.dir, "fixtures", "claude-bg-stdout.txt"), "utf8");

describe("crew launch", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());
  const crew = () => join(repo.dir, ".git", "spec-board", "crew");

  function setUp(withRun = true) {
    repo = repoWithOrigin("crew-launch-");
    mkdirSync(crew(), { recursive: true });
    if (withRun) writeFileSync(join(crew(), "run.md"), newRunFile({ overseer: "48777164-0d07", runner: "anton-haskevych", started: "2026-10-12T20:00:00-07:00", caps: { workers: 2, babysitters: 1 } }));
  }

  const fresh = (path: string): Placement => ({ kind: "added", path, branch: "feat/checkout-pr-a", how: "created", setup: { copied: [] }, bootstrap: "fresh-tree" });
  const placeAt = (placement: Placement) => async () => ({ ok: true as const, value: placement });

  test("writes the brief, starts claude --bg in the placed tree and records the id", async () => {
    setUp();
    const calls: string[][] = [];
    const deps = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { stdout: BACKGROUNDED }]], calls) });
    const result = await crewLaunch(repo.dir, ["execute", "checkout", "phase-3", "--note", "Merge main first"], deps, placeAt(fresh("/trees/checkout-pr-a")));

    expect(result.split("\n").at(-1)).toBe("Launched: background 8b25966f · checkout execute 3");
    const brief = join(realpathSync(crew()), "briefs", "checkout#3.md");
    expect(calls[0]).toEqual(["claude", "--bg", "-n", "checkout execute 3", "--permission-mode", "bypassPermissions", "--append-system-prompt-file", brief, "/spec-driven:spec execute checkout 3"]);
    const text = readFileSync(brief, "utf8");
    expect(text).toContain("You are a crew worker started by the overseer session 48777164-0d07.");
    expect(text).toContain("Spec checkout · phase 3 · tree /trees/checkout-pr-a");
    expect(text).toContain("- Merge main first\n- Fresh tree: work through gate fresh-tree");
    const run = readFileSync(join(crew(), "run.md"), "utf8");
    expect(parseRunFile(run).launched).toMatchObject([{ id: "8b25966f", title: "checkout execute 3" }]);
    expect(parseRunFile(run).launched[0]?.at).toMatch(/^2026-10-1\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
    expect(run).toContain("launched 8b25966f · checkout execute 3");
  });

  test("a babysitter with hold: hold-for-review brief, hold in the prompt, brief named for the PR group", async () => {
    setUp();
    const calls: string[][] = [];
    const deps = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { stdout: BACKGROUNDED }]], calls) });
    const found: Placement = { kind: "found", path: "/trees/checkout-pr-b", branch: "feat/checkout-pr-b" };
    await crewLaunch(repo.dir, ["babysit", "checkout", "B", "hold"], deps, placeAt(found));
    expect(calls[0]?.at(-1)).toBe("/spec-driven:spec babysit checkout B hold");
    const text = readFileSync(join(crew(), "briefs", "checkout#pr-B.md"), "utf8");
    expect(text).toContain("Spec checkout · PR group B · tree /trees/checkout-pr-b");
    expect(text).toContain("Ship mode for this spec: hold-for-review.");
  });

  test("a worker's ship mode comes from the spec in its tree", async () => {
    setUp();
    const tree = join(repo.root, "tree-a");
    mkdirSync(join(tree, "docs", "specs", "checkout"), { recursive: true });
    writeFileSync(join(tree, "docs", "specs", "checkout", "CLAUDE.md"), "---\nstatus: active\nship: auto\n---\n# Checkout\n");
    const deps = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { stdout: BACKGROUNDED }]]) });
    await crewLaunch(repo.dir, ["execute", "checkout", "3"], deps, placeAt({ kind: "found", path: tree, branch: "feat/checkout-pr-a" }));
    expect(readFileSync(join(crew(), "briefs", "checkout#3.md"), "utf8")).toContain("Ship mode for this spec: auto.");
  });

  test("a spec without ship: takes settings pr.ship from its tree", async () => {
    setUp();
    const tree = join(repo.root, "tree-b");
    mkdirSync(join(tree, "docs", "specs", "checkout"), { recursive: true });
    mkdirSync(join(tree, "docs", "specs", "_playbook"), { recursive: true });
    writeFileSync(join(tree, "docs", "specs", "checkout", "CLAUDE.md"), "---\nstatus: active\n---\n# Checkout\n");
    writeFileSync(join(tree, SETTINGS_FILE), "---\npr:\n  ship: hold-for-review\n---\n");
    const deps = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { stdout: BACKGROUNDED }]]) });
    await crewLaunch(repo.dir, ["execute", "checkout", "3"], deps, placeAt({ kind: "found", path: tree, branch: "feat/checkout-pr-a" }));
    expect(readFileSync(join(crew(), "briefs", "checkout#3.md"), "utf8")).toContain("Ship mode for this spec: hold-for-review (settings pr.ship).");
  });

  test("a busy tree or a failed claude --bg records nothing", async () => {
    setUp();
    const before = readFileSync(join(crew(), "run.md"), "utf8");
    const busy: Placement = { kind: "busy", path: "/trees/x", branch: "b", holder: "after checkout 2 (s1)" };
    expect(await crewLaunch(repo.dir, ["execute", "checkout", "3"], crewDeps(), placeAt(busy))).toBe("launch: /trees/x is busy, after checkout 2 (s1); not launched");
    const failing = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { code: 1, stderr: "Workspace not trusted" }]]) });
    const result = await crewLaunch(repo.dir, ["execute", "checkout", "3"], failing, placeAt(fresh("/trees/y")));
    expect(result.split("\n").at(-1)).toBe("launch: claude --bg failed: Workspace not trusted");
    expect(readFileSync(join(crew(), "run.md"), "utf8")).toBe(before);
  });

  test("no run.md: crew start comes first; bad arguments are a usage line", async () => {
    setUp(false);
    expect(await crewLaunch(repo.dir, ["execute", "checkout", "3"], crewDeps(), placeAt(fresh("/t")))).toBe("crew launch: no run.md yet; run crew start first");
    expect(existsSync(join(crew(), "briefs"))).toBe(false);
    expect(await crewLaunch(repo.dir, ["prep", "checkout"], crewDeps())).toStartWith("usage: crew launch");
    expect(await crewLaunch(repo.dir, ["execute", "checkout", "3", "hold"], crewDeps())).toStartWith("usage: crew launch");
  });

  test("a worker's placement is gated to the crew's runner; a babysitter's is not", async () => {
    setUp();
    const places: unknown[] = [];
    const recording = async (spec: string, phase: string, options: object) => {
      places.push([spec, phase, options]);
      return { ok: true as const, value: fresh("/trees/checkout-pr-a") };
    };
    const deps = crewDeps({ runner: claudeAnd([[["claude", "--bg"], { stdout: BACKGROUNDED }]]) });
    await crewLaunch(repo.dir, ["execute", "checkout", "3"], deps, recording);
    await crewLaunch(repo.dir, ["babysit", "checkout", "B"], deps, recording);
    expect(places).toEqual([
      ["checkout", "3", { onlyFor: "anton-haskevych" }],
      ["checkout", "pr-B", { existingOnly: true }],
    ]);
  });

  test("a run with no runner launches nothing", async () => {
    setUp();
    const run = join(crew(), "run.md");
    writeFileSync(run, readFileSync(run, "utf8").replace("runner: anton-haskevych\n", ""));
    expect(await crewLaunch(repo.dir, ["execute", "checkout", "3"], crewDeps(), placeAt(fresh("/t")))).toBe("crew launch: can't tell who runs this crew; run crew start again");
    expect(existsSync(join(crew(), "briefs"))).toBe(false);
  });
});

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
