import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hookDir } from "../hooks/codex-scope";
import { createContextFixture } from "./context-fixture";
import { isolatedRunner, isolatedAsyncRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { createTree, type Tree } from "./tree";
import { checkOwnershipPair, checkWorkspaceEntry } from "./ownership-entry-fixture";
import { packagedFixture } from "./packaged-entry-fixture";
import { ordinaryCommands, supportCards } from "./ordinary-commands";
import { ordinaryRevision } from "./ordinary-revision";
import { checkPairedOperations } from "./paired-operations-fixture";
import { checkInstalledRestart } from "./installed-restart-fixture";

let tree: Tree;
let legacy: TestRepo;
let pilot: WorkingCopy;
let root: string, revision: string, version: string;
let cli: ReturnType<typeof packagedFixture>["cli"];
let options: ReturnType<typeof packagedFixture>["options"];
let fixtureDaemon: ReturnType<typeof packagedFixture>["fixtureDaemon"];
let stop: () => void;

beforeEach(() => {
  tree = createTree("pkg-entry-");
  legacy = repoWithOrigin("pkg-legacy-");
  pilot = legacy.clone("pilot");
  ({ root, revision, version, cli, options, fixtureDaemon, stop } = packagedFixture(tree, pilot, legacy));
  const fixture = createContextFixture();
  cpSync(join(fixture.project, "docs"), join(pilot.dir, "docs"), { recursive: true });
  fixture.cleanup();
});
afterEach(() => { stop?.(); legacy?.cleanup(); tree?.cleanup(); });

test("ordinary aliases and the main skill reach the shared spec workflow", () =>
  ordinaryCommands(pilot, legacy, { root, revision, version, cli, options, fixtureDaemon, stop }), 30000);

test("Spec Support records a scoped incident on the plugin board and follows it through recovery", () =>
  supportCards(pilot, legacy, { root, revision, cli, fixtureDaemon }), 60_000);

function installedPair() {
  pilot.commitAll("checkout phases");
  pilot.git("push", "origin", "main");
  const home = realpathSync(tree.root);
  const { bin } = fixtureDaemon("namesake", home);
  return { home, bin, cwd: realpathSync(pilot.dir), codexRoot: root, revision, git: pilot.git };
}

test("ordinary revision binds a second spec through save and independent pickup", () =>
  ordinaryRevision(pilot, legacy, { root, revision, version, cli, options, fixtureDaemon, stop },
    { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => new Date(), env: {} }), 60_000);

test("private ownership entry verifies both packages and compares native claims across processes", async () => {
  await checkOwnershipPair(installedPair());
}, 60_000);

test("Claude current entry rechecks both installations and project participants under the release lease", async () => {
  pilot.commitAll("checkout phases");
  pilot.git("push", "origin", "main");
  const home = realpathSync(tree.root);
  const entry = join(root, "skills/spec/tools/tests/claude-paired-entry-child.ts");
  const child = Bun.spawn([process.execPath, entry], {
    cwd: pilot.dir, stdout: "pipe", stderr: "pipe", timeout: 80_000, env: {
      HOME: home, TMPDIR: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
      GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
    },
  });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, errors + out).toBe(0);
}, 90_000);

test("private workspace entry creates, reuses and protects a resumed checkout before pruning", async () => {
  await checkWorkspaceEntry(installedPair());
}, 60_000);

test("discovered writer pair pins the caller and requires scoped authority through claim and placement", async () => {
  await checkPairedOperations({ ...installedPair(), version });
}, 100_000);

test.each(["codex", "claude"] as const)("%s installed restart requires current selections, catalogs and exact approval", async runtime => {
  await checkInstalledRestart(pilot, realpathSync(tree.root), { root, version, revision }, runtime);
}, 90_000);

test("host restart verifies a plain reply in a fresh Bun process against the prior native question", async () => {
  await checkInstalledRestart(pilot, realpathSync(tree.root), { root, version, revision }, "host");
}, 90_000);

test("actual copied candidate CLI reaches stored context through a disposable read-only daemon fixture", async () => {
  const native = fixtureDaemon();
  const result = await cli(options(), native.env);
  expect(result.code, JSON.stringify(result, null, 2)).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toContain(`Candidate: ${root}`);
  expect(result.stdout).toContain(revision);
  expect(result.stdout).toContain("CLI 0.177.1");
  expect(result.stdout).toContain("Request: execute checkout 2");
  expect(result.stdout).toContain("Local edit feedback scoped to this thread");
  expect(result.stdout).toContain("does not prove hook trust or delivery");
  expect(result.stdout).toContain("Picked: Phase 2");
  expect(native.methods).toEqual(["initialize", "initialized", "thread/loaded/list", "thread/read"]);
  expect(existsSync(join(root, ".git"))).toBe(false);
  expect(existsSync(join(root, "node_modules"))).toBe(false);
  expect(existsSync(join(pilot.dir, ".git/spec-board/claims"))).toBe(false);
});

test("the installed-style observation entry binds an alias, preserves JSON and rejects command tails", async () => {
  const { methods, env } = fixtureDaemon();
  const header = ["--observe", "--revision", revision];
  const attempt = await cli([...header, "--", "status", "checkout", "2", "--", "phase", "tick"], env);
  expect(attempt.code).toBe(1);
  expect(methods).toEqual([]);
  const status = await cli([...header, "--skill", join(root, "skills/spec-status/SKILL.md"), "--", "checkout"], env);
  expect(status.code, status.stdout).toBe(0);
  expect(status.stdout).toContain("Workflow: project-observation");
  expect(status.stdout).toContain("1 of 2 done");
  const list = await cli([...header, "--", "list", "--json", "--local"], env);
  expect(list.code, list.stdout).toBe(0);
  expect(JSON.parse(list.stdout).specs[0].name).toBe("checkout");
  expect(methods).toEqual([]);
});

test("installed board alias renders v3 JSON without registering feedback or taking a claim", async () => {
  const { methods, env } = fixtureDaemon();
  const header = ["--observe", "--revision", revision, "--skill", join(root, "skills/spec-list/SKILL.md"), "--"];
  const result = await cli([...header, "ready", "--for", "me", "--json", "--local"], env);
  expect(result.code, result.stdout).toBe(0);
  expect(JSON.parse(result.stdout).board).toMatchObject({ version: 3, lanes: { ready: expect.any(Array) } });
  expect(methods).toEqual([]);
  expect(existsSync(hookDir("package-own", tree.root))).toBe(false);
  expect(existsSync(join(pilot.dir, ".git/spec-board/claims"))).toBe(false);
});

test("packaged mode files do not grant pilot access and missing list instructions block discovery", async () => {
  const { methods, env } = fixtureDaemon();
  for (const mode of ["list", "babysit", "oversee-crew"]) {
    const result = await cli(options(mode), env);
    expect(result.code, result.stdout).toBe(1);
    expect(result.stdout).toContain(mode + " unavailable in local-pilot");
  }
  rmSync(join(root, "skills/spec/list.md"));
  for (const args of [["--assets"], ["--observe", "--revision", revision, "--", "list", "--local"]]) {
    const result = await cli(args, env);
    expect(result.code, result.stdout).toBe(1);
    expect(result.stdout).toContain("candidate assets missing or unreadable");
  }
  expect(methods).toEqual([]);
});

test("packaged entry rejects stale content, missing identity and outward actions without daemon calls", async () => {
  const native = fixtureDaemon();
  const outward = await cli([...options(), "--", "push"], native.env);
  expect(outward.code).toBe(1);
  expect(outward.stdout).toContain("unavailable in local-pilot");
  const missing = await cli(options(), { ...native.env, CODEX_THREAD_ID: "" });
  expect(missing.code).toBe(1);
  expect(missing.stdout).toContain("identity unavailable");
  writeFileSync(join(root, "skills/spec/status.md"), "Changed canonical asset\n");
  const changed = await cli(options(), native.env);
  expect(changed.code).toBe(1);
  expect(changed.stdout).toContain("candidate revision differs");
  expect(native.methods).toEqual([]);
});

test("asset inspection has no native reads and shared modes route through the capability contract", async () => {
  const native = fixtureDaemon();
  const result = await cli(["--assets"], native.env);
  expect(result.code, result.stdout + result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ root, version, revision });
  expect(native.methods).toEqual([]);
  for (const file of ["SKILL.md", "execute.md", "handoff.md", "update.md"]) {
    expect(await Bun.file(join(root, "skills/spec", file)).text()).toContain("capabilities.md");
  }
  expect(await Bun.file(join(root, "skills/spec/SKILL.md")).text()).toContain("native-entry.md");
});

test("source fixture completes explicit recall/correction/local handoff and fresh-process pickup, without native acceptance", async () => {
  const native = fixtureDaemon();
  const spec = "docs/specs/checkout";
  pilot.write(`${spec}/phases/phase-2.md`, "**Goal:** Total.\n- [ ] implement total in `src/total.ts`\n");
  pilot.write(`${spec}/phases/phase-3.md`, "**Goal:** Native acceptance.\n- [ ] real model cycle\n");
  pilot.write(`${spec}/progress.md`, await Bun.file(join(pilot.dir, spec, "progress.md")).text() + "- [ ] Phase 3 — Native acceptance → `phases/phase-3.md`\n");
  pilot.write("docs/specs/_ledger/gotcha-total.md", "---\nkind: gotcha\npaths: [src/**]\ncreated: a\nseen-in: [checkout]\n---\n# Keep totals numeric\nDo not concatenate strings.\n");
  pilot.commitAll("fixture baseline");
  const baseline = pilot.git("rev-parse", "HEAD");
  const remote = legacy.git("--git-dir", legacy.origin, "rev-parse", "main");
  async function command(args: string[], mode = "execute") {
    const result = await cli([...options(mode), "--", ...args], native.env);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    return result.stdout;
  }
  const entry = await cli(options(), native.env);
  expect(entry.stdout).toContain("through the verified entry before edits");
  expect(entry.stdout).not.toContain("the edit hook");
  expect(await command(["lessons", "recall", "src/total.ts"])).toContain("Do not concatenate strings.");
  await implementFixtureTotal(command, spec);
  const handoff = await cli(options("handoff"), native.env);
  expect(handoff.stdout).toContain("Request: handoff checkout 2");
  expect(handoff.stdout).toContain("Ownership: not acquired");
  pilot.commitAll("[handoff] checkout: local fixture cycle");
  const committed = pilot.git("rev-parse", "HEAD");
  expect(committed).not.toBe(baseline);
  expect(pilot.git("status", "--porcelain")).toBe("");
  for (const args of [["claim", "take"], ["trees", "prune"], ["board"], ["push"], ["publish-docs"], ["launch"], ["crew"]]) {
    const refusal = await cli([...options("handoff"), "--", ...args], native.env);
    expect(refusal.code).toBe(1);
    expect(refusal.stdout).toContain("unavailable in local-pilot");
  }
  const fresh = fixtureDaemon("fresh-fixture");
  const pickup = await cli(options("resume"), fresh.env);
  expect(pickup.code).toBe(0);
  expect(pickup.stdout).toContain("Stage A only");
  const stageB = ["--", "context", "execute", "checkout", "2"];
  expect((await cli([...options("resume"), ...stageB], fresh.env)).code).toBe(1);
  expect((await cli([...options("resume"), "--confirmed", ...stageB], fresh.env)).stdout).toContain("Picked: Phase 2");
  expect(pickup.stdout).toContain(`Candidate: ${root}`);
  expect(pickup.stdout).toContain(revision);
  expect(pickup.stdout).toContain("Initiating: codex/configured-local-daemon/fresh-fixture");
  expect(pickup.stdout).toContain("Run actual installed candidate model acceptance");
  expect(pickup.stdout).toContain("gotcha-local-total.md");
  expect(pickup.stdout).toContain("| 2 — Aggregate | ✅ done |");
  expect(pilot.git("rev-parse", "HEAD")).toBe(committed);
  expect(legacy.git("--git-dir", legacy.origin, "rev-parse", "main")).toBe(remote);
  expect(existsSync(join(pilot.dir, ".git/spec-board/claims"))).toBe(false);
  expect([...native.methods, ...fresh.methods].every((method) => ["initialize", "initialized", "thread/loaded/list", "thread/read"].includes(method))).toBe(true);
}, 30_000);

async function implementFixtureTotal(command: (args: string[], mode?: string) => Promise<string>, spec: string) {
  pilot.write("src/total.ts", "export const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);\n");
  const check = Bun.spawnSync([process.execPath, "-e", 'import { total } from "./src/total"; if (total([2, 3]) !== 5 || total([]) !== 0) process.exit(1);'], { cwd: pilot.dir });
  expect(check.exitCode).toBe(0);
  pilot.write(`${spec}/ledger/gotcha-local-total.md`, "# invalid edit\n");
  expect(await command(["doctor", "checkout", "--file", "ledger/gotcha-local-total.md"])).toContain("ledger entry has no frontmatter");
  pilot.write(`${spec}/ledger/gotcha-local-total.md`, "---\nkind: gotcha\napplies-to: [phase 2]\ncreated: a\n---\n# Keep totals numeric\nValidated the real fixture code. Native acceptance remains pending.\n");
  pilot.write(`${spec}/ledger/INDEX.md`, await Bun.file(join(pilot.dir, spec, "ledger/INDEX.md")).text() + "- `gotcha-local-total.md` — [phase 2] — keep totals numeric\n");
  expect(await command(["doctor", "checkout", "--file", "ledger/gotcha-local-total.md"])).toContain("doctor: clean (1 file)");
  expect(await command(["phase", "tick", "checkout", "2", "implement total"], "update")).toContain("Phase 2 complete");
  expect(await Bun.file(join(pilot.dir, spec, "progress.md")).text()).toContain("- [x] Phase 2");
  pilot.write(`${spec}/in-flight/phase-2.md`, "# In-flight state\n\n## Where things stand\n\nLocal fixture implementation complete; read ledger/gotcha-local-total.md.\n\n## Pick up from here\n\nRun actual installed candidate model acceptance; this socket cycle is source evidence only.\n");
  for (const file of ["phases/phase-2.md", "progress.md", "ledger/INDEX.md", "in-flight/phase-2.md"]) {
    expect(await command(["doctor", "checkout", "--file", file], "handoff")).toContain("doctor: clean (1 file)");
  }
  expect(await command(["doctor", "checkout"], "handoff")).toContain("doctor: clean (1 spec)");
}

test("board settings and a configured origin cannot activate remote work, even after bootstrap", async () => {
  const native = fixtureDaemon();
  const trace = join(tree.root, "git.trace");
  const env = { ...native.env, GIT_TRACE: trace };
  pilot.write("docs/specs/_playbook/settings.md", "---\nboard:\n  record: on\n---\n");
  const tracking = "refs/spec-board-remote/record";
  const baseline = pilot.git("rev-parse", "HEAD");
  pilot.git("update-ref", tracking, baseline);
  const remote = () => legacy.git("--git-dir", legacy.origin, "show-ref");
  const before = remote();
  for (const args of [[], ["ready", "checkout"], ["phase", "tick", "checkout", "2", "model"]]) {
    const result = await cli([...options(), "--", ...args], env);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    if (args[0] === "phase") expect(result.stdout).toContain("Phase 2 complete");
  }
  const gitTrace = await Bun.file(trace).text();
  expect(gitTrace).toContain("git rev-parse");
  expect(gitTrace.match(/git (fetch|ls-remote|push|update-ref)\b/g)).toBeNull();
  expect(pilot.git("rev-parse", tracking)).toBe(baseline);
  expect(remote()).toBe(before);
  expect(existsSync(join(pilot.dir, ".git/spec-board/outbox"))).toBe(false);
}, 30_000);

test("a later tick cannot follow a phase symlink into another checkout", async () => {
  const native = fixtureDaemon();
  expect((await cli(options(), native.env)).code).toBe(0);
  const phase = "docs/specs/checkout/phases/phase-2.md";
  const original = await Bun.file(join(pilot.dir, phase)).text();
  legacy.write(phase, original);
  rmSync(join(pilot.dir, phase));
  symlinkSync(join(legacy.dir, phase), join(pilot.dir, phase));
  const result = await cli([...options(), "--", "phase", "tick", "checkout", "2", "model"], native.env);
  expect(result.code).toBe(1);
  expect(await Bun.file(join(legacy.dir, phase)).text()).toBe(original);
});

test("lesson updates cannot escape the pilot through a linked project ledger", async () => {
  const native = fixtureDaemon();
  const lesson = "docs/specs/_ledger/gotcha-total.md";
  const original = "---\nkind: gotcha\npaths: [src/**]\ncreated: a\nseen-in: [other]\n---\n# Keep totals numeric\n";
  legacy.write(lesson, original);
  symlinkSync(join(legacy.dir, "docs/specs/_ledger"), join(pilot.dir, "docs/specs/_ledger"), "dir");
  const result = await cli([...options(), "--", "lessons", "add", "gotcha-total.md", "checkout"], native.env);
  expect(result.code).toBe(1);
  expect(await Bun.file(join(legacy.dir, lesson)).text()).toBe(original);
});

test("an alias binds only its own package and passes the actual hint through shared parsing", async () => {
  const native = fixtureDaemon();
  const alias = "skills/spec-execute/SKILL.md";
  const args = ["--request", "checkout Phase-2!", ...options().slice(2)];
  for (const invalid of [
    ["--skill", join(import.meta.dir, "../../../..", alias), ...args],
    ["--skill", join(root, alias), ...args, "--request", "checkout 2"],
    ["--skill", join(root, alias), "--request", "checkout 2 status", ...options().slice(2)],
  ]) expect((await cli(invalid, native.env)).code).toBe(1);
  expect(native.methods).toEqual([]);
  const result = await cli(["--skill", join(root, alias), ...args], native.env);
  expect(result.code, result.stdout).toBe(0);
  expect(result.stdout).toContain("Request: execute checkout 2");
  expect(result.stdout).toContain("Picked: Phase 2");
});

test("private paired cleanup verifies current entry and explicit prune authority through the last session refresh", async () => {
  const { checkPairedCleanup } = await import("./paired-cleanup-fixture");
  await checkPairedCleanup(pilot, realpathSync(tree.root), { root, version, revision });
}, 155_000);

test("drained writer recovery requires fresh approval and preserves concurrent work", async () => {
  const { checkDrained } = await import("./writer-drained-fixture");
  const { isolatedRunner } = await import("./git-repo");
  await checkDrained(pilot, legacy, realpathSync(tree.root), { root, version, revision }, isolatedRunner);
}, 90_000);

test("native writer recovery binds two turns to the old contract without manual IDs", async () => {
  const { checkNativeRebind } = await import("./native-rebind-fixture");
  const { isolatedRunner } = await import("./git-repo");
  await checkInstalledRestart(pilot, realpathSync(tree.root), { root, version, revision },
    host => checkNativeRebind(pilot, isolatedRunner, host));
}, 150_000);

test("private native claim binds take and release to the active turn and exact preview", async () => {
  const { checkNativeClaim } = await import("./native-claim-fixture");
  await checkNativeClaim(legacy);
}, 155_000);

test.each(["take", "release"] as const)("private native recovery reconciles a lost %s reply without another push", async action => {
  const { checkNativeRecovery } = await import("./native-claim-recovery-fixture");
  await checkNativeRecovery(pilot, realpathSync(tree.root), { root, version, revision }, action);
}, 180_000);

test("writer recovery cannot activate a project or take approval from command arguments", async () => {
  const daemon = fixtureDaemon();
  const before = pilot.git("status", "--porcelain", "--untracked-files=all");
  const marker = join(pilot.dir, ".git/spec-board/writer-floor.json");
  expect(await Bun.file(marker).exists()).toBeFalse();
  for (const args of [[], ["restart"], ["rebind", "--yes"], ["rollback", "--reply", "--reply"], ["rollback", "Yes, roll back"]]) {
    const result = await cli(["--recover-writers", ...args], daemon.env);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("expected rebind or rollback");
  }
  expect(daemon.methods).toEqual([]);
  expect(pilot.git("status", "--porcelain", "--untracked-files=all")).toBe(before);
  expect(await Bun.file(marker).exists()).toBeFalse();
});
