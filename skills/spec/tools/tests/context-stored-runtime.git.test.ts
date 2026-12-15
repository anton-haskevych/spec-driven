import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createStoredRuntimeContextCommand } from "../commands/stored-runtime-context";
import { claudeSessionReader } from "../runtime/claude/sessions";
import { codexSessionReader } from "../runtime/codex/sessions";
import type { CodexSource } from "../runtime/sessions";
import { run } from "../spec";
import { createContextFixture } from "./context-fixture";
import { claim, liveSession } from "./factories";
import { isolatedRunner, isolatedAsyncRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { runCodexObservation, type CodexObservationDeps } from "../runtime/codex/observe";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { board } from "./board-factories";
import { cannedGh } from "./stub-runner";
import { gitAt } from "../core/git";
import { pushClaim } from "../claims/remote";
import { managedPickupChecks } from "./managed-pickup";
import { managedTargetChecks } from "./managed-target-remote";
import { managedOrientationChecks } from "./managed-target-approval";
import { managedPackChecks } from "./managed-pack";
import { checkClaudePairedContext } from "./claude-paired-context-fixture";
import { checkClaudePairedConfirm } from "./claude-paired-confirm-fixture";
import { interruptedPickup } from "./interrupted-pickup";
import { interruptedRace } from "./interrupted-pickup-race";
import { acceptedJoinedFeature } from "./accepted-joined-feature";
import { interruptedProcess } from "./interrupted-pickup-process";
import { installedFileCases } from "./installed-file-proof-cases";
import { trackingPilot } from "./file-tracking";
import { installedClaudeFiles } from "./installed-claude-file-cases";
import { parallelSeedChecks } from "./parallel-proof-cases";
import { preSendCase } from "./pre-send-recovery";
import { checkPublishedStart } from "./published-start-git";
import { mixedJoinedHistory, verifyPublishedFeature } from "./joined-published-progress";
import { dropJoinedRejection } from "./installed-joined-recovery";
import { managedClaudeRetry } from "./claude-managed-request-trial";
import { checkSavedNote } from "./phase-note-recovery-git";
const claude = { runtime: "claude", key: "fixture-home" } as const;
const codex = { runtime: "codex", key: "fixture-daemon" } as const;
let repo: TestRepo;
let reads: { claude: number; codex: number; storage: number };
let claimsDir: string;

beforeEach(() => {
  repo = repoWithOrigin("stored-context-");
  const fixture = createContextFixture();
  fixture.write("progress.md", "- [ ] Phase 2 — Busy → `phases/phase-2.md`\n- [ ] Phase 3 — Unknown → `phases/phase-3.md`\n- [ ] Phase 4 — Free → `phases/phase-4.md`\n");
  for (const id of ["2", "3", "4"]) fixture.write(`phases/phase-${id}.md`, "---\nneeds: []\n---\n- [ ] work\n");
  cpSync(join(fixture.project, "docs"), join(repo.dir, "docs"), { recursive: true });
  fixture.cleanup();
  claimsDir = join(repo.dir, ".git", "spec-board", "claims");
  mkdirSync(claimsDir, { recursive: true });
  reads = { claude: 0, codex: 0, storage: 0 };
});
afterEach(() => repo?.cleanup());
test("recovers the original save twice after an approved tick", () => checkSavedNote(repo, isolatedRunner), 60_000);
test("pre-send recovery needs a fresh handoff and exact unchanged publication", () => preSendCase(repo, isolatedRunner), 480_000);
test("private Claude managed caller retries only with the original attempt and a fresh approved handoff",
  () => managedClaudeRetry(repo), 480_000);
test("installed file proof with docs on branch", () => installedFileCases(repo, "branch"), 480_000);
test("installed file handoff after an atomic rejection requires one fresh approval and both original tips",
  () => installedFileCases(repo, "main", "rejected"), 540_000);
test("installed file handoff after a branch-only rejection requires a fresh approval for just the feature ref",
  () => installedFileCases(repo, "branch", "rejected"), 540_000);
test("consecutive managed phases sync the prior published note only after explicit approval",
  () => installedFileCases(repo, "main", "consecutive"), 750_000);
test("first start of the unnoted second phase requires approved predecessor sync and a fresh start decision",
  () => installedFileCases(repo, "main", "new-phase"), 750_000);
test("private Claude verifies Codex completion in another clone before first sync, start and handoff",
  () => installedFileCases(repo, "main", "claude-next"), 850_000);
test("marked SDK first start from Codex requires separate sync, start, untracked note and handoff approvals",
  () => installedFileCases(repo, "main", "sdk-next"), 850_000);
test.each(["normal", "added", "deleted", "reverted", "ambiguous", "progress", "group"] as const)("published predecessor history (%s)",
  change => checkPublishedStart(repo, isolatedRunner, change), 45_000);
test("installed Claude file proof with docs on main", () => installedClaudeFiles(repo, "main"), 480_000);
test("installed joined roundtrip binds both host approvals to task progress, notes and released claims",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner }), 600_000);
test("installed reverse joined roundtrip preserves two approved tasks, both evidence records and the latest handoff",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true }), 600_000);
test("already published joined work is verified without any feature send",
  () => verifyPublishedFeature(repo, isolatedRunner), 30_000);
test("joined handoff selects the last evidenced published commit and rejects unverified ranges",
  () => mixedJoinedHistory(repo, isolatedRunner), 30_000);
test("both installed hosts update joined tasks after publishing new commits and hand off without a second feature send",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true, published: true }), 780_000);
test("both installed hosts approve only the unpublished suffix after a joined task commit",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true, published: "mixed" }), 850_000);
test("parallel seed checks independent physical clones and permits one fixture title change before pickup",
  () => parallelSeedChecks(repo, isolatedRunner), 90_000);
test("installed parallel joined phases preserve both claims and refresh a stale handoff approval",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, parallel: true }), 900_000);
test("installed joined setup with docs on branch refuses both file and registered handoffs before pickup",
  () => installedClaudeFiles(repo, "branch", { joined: isolatedRunner }), 180_000);
test("installed joined handoffs reconcile lost board replies on both hosts without repeating either note",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, loseNote: true }), 780_000);
test("installed joined feature loss preserves the original writer and completes once on both hosts",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, loseFeature: true }), 660_000);
test("installed joined feature rejection requires fresh consent and preserves the already published note",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true, rejectFeature: true }), 600_000);
test("installed Codex retries a rejected joined suffix only with its exact published prefix and fresh consent",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true, published: "mixed", rejectFeature: true }), 850_000);
test("installed Codex keeps mixed joined work held if the feature response is missing", async () => {
  const verifyLost = dropJoinedRejection(repo.origin);
  await installedClaudeFiles(repo, "main", { joined: isolatedRunner, reverse: true, published: "mixed", rejectFeature: true });
  verifyLost();
}, 850_000);
test("installed Claude retries a rejected joined feature only after a fresh decision with the original grant",
  () => installedClaudeFiles(repo, "main", { joined: isolatedRunner, rejectFeature: true }), 620_000);
test("installed Claude pre-send retry, Codex pickup and handoff, then rebind and rollback after both packages move",
  () => installedClaudeFiles(repo, "main", "retry"), 780_000);
test.each(["rejected", "retry"] as const)("installed Claude branch file retry requires fresh approval before Codex pickup (%s)",
  mode => installedClaudeFiles(repo, "branch", mode), 600_000);
test("Codex recovers a lost branch reply under the original approval after Claude hands off",
  () => installedClaudeFiles(repo, "branch", "lost"), 580_000);
test("held branch publication requires fresh release approval after package replacement and refuses moved roots, changed bytes and mismatched sessions",
  () => installedClaudeFiles(repo, "branch", "restore"), 700_000);

test.each(["status", "cwd", "occupant"] as const)("installed tracking checkout handoff during thread drift: %s", motion =>
  installedFileCases(repo, "main", source => trackingPilot(source, motion, isolatedRunner)), 480_000);

test.each(["after", "before"] as const)("handoff worker exits %s remote acceptance",
  stop => interruptedProcess(repo, isolatedRunner, stop), 480_000);

test("private managed target reads the exact active skill and qualified mirrored claim without writing",
  () => managedTargetChecks(repo, isolatedRunner), 160_000);

test.each(["resume", "alternative", "execute", "joined", "sync"] as const)("implicit managed %s binds its original request without repicking",
  mode => managedOrientationChecks(repo, isolatedRunner, mode), 230_000);

test("a lost atomic handoff reply leaves one publication for the opposite host", () => interruptedPickup(repo, isolatedRunner), 480_000);
test.each(["none", "feature", "main", "claim", "late-holder", "record", "lease", "refusal", "not-sent"] as const)(
  "joined feature acknowledgement under interruption: %s",
  race => acceptedJoinedFeature(repo, isolatedRunner, isolatedAsyncRunner, race), 100_000,
);
test.each(["feature", "main", "claim", "record", "refusal"] as const)(
  "uncertain handoff preserves ownership after %s evidence changes",
  race => interruptedRace(repo, isolatedRunner, isolatedAsyncRunner, race), 90_000,
);

managedPickupChecks(() => repo, isolatedRunner, cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]));
managedPackChecks(() => repo, isolatedRunner, cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]));
test("Claude context before and after mixed activation in a copied pair", () => checkClaudePairedContext(repo), 60_000);
test("protected Claude status and list stay read-only in a copied pair", () => checkClaudePairedContext(repo, true), 60_000);
test("Claude confirmed pickup binds separate turns to the exact paired context and registration", () => checkClaudePairedConfirm(repo), 185_000);

function command(legacySource: typeof claude | undefined) {
  return createStoredRuntimeContextCommand({
    env: { CODEX_THREAD_ID: "same" }, now: () => "2026-11-09T12:00:00Z", legacySource,
    runner: { run(argv, options) {
      if (argv.includes("--git-common-dir")) reads.storage++;
      return isolatedRunner.run(argv, options);
    } },
    readers: [
      claudeSessionReader(claude, () => { reads.claude++; return { ok: true, value: [liveSession({ sessionId: "same" })] }; }),
      codexSessionReader(codex, async () => { reads.codex++; return { ok: false, reason: "fixture source offline" }; }),
    ],
  });
}

function writeClaim(phase: string, source: CodexSource = codex, id = "other", workspace = "/other-tree") {
  const text = JSON.stringify({ schemaVersion: 1, spec: "checkout", phase,
    ref: { source, id }, workspace, claimedAt: "now", sessionName: `Worker ${phase}` });
  writeFileSync(join(claimsDir, `checkout#${phase}.json`), text);
  return text;
}

function observer() {
  const cwd = realpathSync(repo.dir);
  const methods: string[] = [];
  const commands: string[][] = [];
  const deps: CodexObservationDeps = {
    assets: { root: repo.root, version: "test", revision: "verified" },
    env: { CODEX_THREAD_ID: "same", CLAUDE_CONFIG_DIR: join(repo.root, "missing-claude") },
    now: () => "2026-12-11T12:00:00Z",
    runner: { run(argv, options) { commands.push([...argv]); return isolatedRunner.run(argv, options); } },
    asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]),
    observe: fixtureObserver({ same: nativeThread("same", cwd), another: nativeThread("another", cwd) }, methods),
  };
  const observe = (...command: string[]) => runCodexObservation({ cwd, revision: "verified", command }, deps);
  return { cwd, methods, commands, deps, observe };
}

test("native observation refuses unsupported actions, invalid sources and stale releases before dispatch", async () => {
  const { cwd, methods, commands, deps, observe } = observer();
  for (const args of [["claim", "take"], ["context", "execute", "checkout"], ["board", "--push"], ["update", "checkout", "2"]]) {
    expect((await observe(...args)).ok).toBe(false);
  }
  expect((await runCodexObservation({ cwd, command: ["list"], revision: "old" }, deps)).ok).toBe(false);
  deps.env = { CODEX_THREAD_ID: "same", CLAUDE_CODE_SESSION_ID: "same" };
  expect((await observe("status", "checkout")).ok).toBe(false);
  expect(commands).toEqual([]);
  expect(methods).toEqual([]);
  deps.env = { CODEX_THREAD_ID: "absent" };
  const list = await observe("list", "--json");
  expect(list.ok && JSON.parse(list.value).specs[0].name).toBe("checkout");
  expect(methods).toEqual([]);
  expect(commands.flat()).not.toContain("push");
  expect((await observe("board")).ok).toBe(false);
});

test("read-only named context keeps local and remote work visible without registration or mutation", async () => {
  const { cwd, methods, commands, observe } = observer();
  repo.commitAll("normal checkout");
  repo.addWorktree("other", "feat/other");
  const local = writeClaim("2", { runtime: "codex", key: "configured-local-daemon" }, "another", cwd);
  const remote = pushClaim(gitAt(repo.dir, isolatedRunner), {
    holder: { host: "desktop", user: "Taras" }, claim: claim({ spec: "checkout", phase: "3" }),
  }, { kind: "absent" });
  expect(remote.kind).toBe("pushed");
  const refs = () => repo.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  const result = await observe("context", "checkout", "phase", "2");
  if (!result.ok) throw new Error(result.reason);
  expect(result.value).toContain('mode="context"');
  expect(result.value).toContain("checkout#2 · live · Worker 2");
  expect(result.value).toContain("checkout#3 · remote · Taras@desktop");
  expect(result.value).toContain("claude sessions unavailable");
  expect(result.value).not.toMatch(/Picked:|take-over|spec\.ts|run join/);
  expect(methods.filter((m) => m === "thread/loaded/list")).toHaveLength(1);
  expect(commands.filter((row) => row.includes("ls-remote"))).toHaveLength(1);
  expect(commands.flat()).not.toContain("push");
  expect(readFileSync(join(claimsDir, "checkout#2.json"), "utf8")).toBe(local);
  expect(refs()).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
});

test("a missing record cannot masquerade as a current file-backed plan", async () => {
  const { observe } = observer();
  repo.write("docs/specs/checkout/progress.md", "> On the board since 2026-12-11. This list is frozen; the board is the source.\n");
  expect(await observe("status", "checkout", "--local")).toMatchObject({ ok: false, reason: expect.stringContaining("frozen") });
  expect(await observe("list", "table", "--local")).toMatchObject({ ok: false, reason: expect.stringContaining("frozen") });
});

test("board requests pass one qualified snapshot to the shared renderer and return plain JSON", async () => {
  const { methods, deps, observe } = observer();
  repo.commitAll("normal checkout");
  repo.git("push", "-q", "origin", "main");
  let builds = 0;
  deps.buildRuntimeBoard = (inputs, _now, _me, own, who) => {
    builds++;
    expect(inputs.states.has("checkout")).toBe(true);
    expect(inputs.snapshot.coverage.map((c) => c.state)).toEqual(["complete", "unavailable"]);
    expect(inputs.remoteDocuments).toEqual([]);
    expect(own?.id).toBe("same");
    expect(who).toBe("me");
    return board();
  };
  const response = await observe("board", "--who", "me", "--json");
  if (!response.ok) throw new Error(response.reason);
  expect(JSON.parse(response.value).board.version).toBe(board().version);
  expect(builds).toBe(1);
  expect(methods.filter((m) => m === "thread/loaded/list")).toHaveLength(1);
});

test("the configured dispatcher uses disk claims and one source snapshot to skip held phases", async () => {
  writeFileSync(join(claimsDir, "checkout#2.json"), JSON.stringify(claim({ spec: "checkout", phase: "2", sessionId: "same" })));
  const text = writeClaim("3");
  const output = await run(["context", "execute", "checkout"], repo.dir, { context: command(claude) });
  expect(output).toContain("Picked: Phase 4");
  expect(output).toContain("3 (in flight: Worker 3)");
  expect(reads).toEqual({ claude: 1, codex: 1, storage: 1 });
  expect(readFileSync(join(claimsDir, "checkout#3.json"), "utf8")).toBe(text);
});

test("no-name inference uses the same qualified disk rows and resolves a linked worktree", async () => {
  repo.commitAll("spec fixture");
  const tree = repo.addWorktree("worker", "feat/worker");
  const workspace = realpathSync(tree.dir);
  writeClaim("2", codex, "same", workspace);
  const output = await run(["context", "execute"], tree.dir, { context: command(claude) });
  expect(output).toContain('<spec-pack spec="checkout" mode="execute" inferred="true">');
  expect(output).toContain("this tree's claim on phase 2");
  expect(output).toContain("Picked: Phase 2");
  expect(reads).toEqual({ claude: 1, codex: 1, storage: 1 });
});

test("an unknown version refuses before opening session sources or rendering free work", async () => {
  writeFileSync(join(claimsDir, "checkout#2.json"), JSON.stringify({ ...claim({ spec: "checkout", phase: "2" }), schemaVersion: 99 }));
  const output = await run(["context", "execute", "checkout"], repo.dir, { context: command(claude) });
  expect(output).toContain("context: claim checkout#2.json: unsupported claim schema version");
  expect(output).not.toContain("Picked:");
  expect(reads).toEqual({ claude: 0, codex: 0, storage: 1 });
});

test("a missing explicit legacy binding cannot be inferred from configured readers", async () => {
  writeFileSync(join(claimsDir, "checkout#2.json"), JSON.stringify(claim({ spec: "checkout", phase: "2" })));
  expect(await run(["context", "execute", "checkout"], repo.dir, { context: command(undefined) })).toContain("explicit legacy Claude source");
  expect(reads.claude + reads.codex).toBe(0);
});

test("a stored claim from an unconfigured source stays held even when its native ID equals self", async () => {
  writeClaim("2", { runtime: "codex", key: "other-daemon" }, "same");
  const configured = createStoredRuntimeContextCommand({
    env: { CODEX_THREAD_ID: "same" }, runner: isolatedRunner, now: () => "now",
    readers: [{ source: codex, read: async () => ({ sessions: [], coverage: [{ source: codex, state: "complete" }] }) }],
  });
  const output = await run(["context", "execute", "checkout"], repo.dir, { context: configured });
  expect(output).toContain("Picked: Phase 3");
  expect(output).toContain("2 (in flight: Worker 2)");
});

test("identity conflicts refuse before filesystem/Git or source access", async () => {
  const configured = createStoredRuntimeContextCommand({
    env: { CODEX_THREAD_ID: "same", CLAUDE_CODE_SESSION_ID: "same" }, now: () => "now",
    runner: { run() { throw new Error("must not access Git"); } },
    readers: [{ source: codex, read: async () => { throw new Error("must not read source"); } }],
  });
  expect(await run(["context", "execute", "checkout"], repo.dir, { context: configured }))
    .toBe("context: conflicting Claude and Codex runtime identity evidence");
});

test("a caller's read-only claims check consumes the same disk rows before source access", async () => {
  const bytes = writeClaim("2");
  let checks = 0;
  const configured = createStoredRuntimeContextCommand({
    env: { CODEX_THREAD_ID: "same" }, now: () => "now", runner: isolatedRunner,
    readers: [{ source: codex, read: async () => { throw new Error("must not read source"); } }],
    checkClaims(value) {
      checks++;
      expect(value.claims).toHaveLength(1);
      expect(value.claims[0]?.ref.source).toEqual(codex);
      return { ok: false, reason: "caller refuses existing claims" };
    },
  });
  expect(await configured.run(repo.dir, ["execute", "checkout", "2"])).toBe("context: caller refuses existing claims");
  expect(checks).toBe(1);
  expect(readFileSync(join(claimsDir, "checkout#2.json"), "utf8")).toBe(bytes);
});

test.each(["main", "branch", "interrupt"] as const)("Claude paired handoff after work (%s)", async scenario => {
  const { checkClaudePairedHandoff } = await import("./claude-paired-handoff-fixture");
  await checkClaudePairedHandoff(repo, scenario);
}, 430_000);

test.each(["work", "lost"] as const)("Claude paired joined handoff (%s)", async scenario => {
  const { checkClaudePairedJoined } = await import("./claude-paired-joined-fixture");
  await checkClaudePairedJoined(repo, scenario, isolatedRunner);
}, 430_000);

test("the Claude CLI never falls back to an ordinary board read when the paired caller is unavailable", () => {
  const home = realpathSync(repo.root);
  const floor = join(repo.dir, ".git/spec-board/writer-floor.json");
  writeFileSync(floor, "{}");
  const before = repo.git("ls-remote", "origin");
  for (const command of ["board", "list"]) {
    const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../spec.ts"), command, "--local", "--json"], {
      cwd: realpathSync(repo.dir),
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      timeout: 10_000,
    });
    expect(child.stdout.toString()).toContain("writer protection:");
    expect(child.exitCode).toBe(1);
  }
  expect(readFileSync(floor, "utf8")).toBe("{}");
  expect(repo.git("ls-remote", "origin")).toBe(before);
});

test.each(["files", "joined"] as const)("Claude paired progress through last task and handoff (%s)", async plan => {
  const { checkClaudePairedProgress } = await import("./claude-paired-progress-fixture");
  await checkClaudePairedProgress(repo, plan, isolatedRunner);
}, 430_000);
test("Claude paired progress verifies a new published head before its last task and handoff", async () => {
  const { checkClaudePairedProgress } = await import("./claude-paired-progress-fixture");
  await checkClaudePairedProgress(repo, "joined", isolatedRunner, true);
}, 430_000);
