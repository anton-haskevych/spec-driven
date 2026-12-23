import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { hookDir } from "../hooks/codex-state";
import { createContextFixture } from "./context-fixture";
import { isolatedRunner, isolatedAsyncRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { createTree, type Tree } from "./tree";
import { packagedFixture } from "./packaged-entry-fixture";
import { ordinaryCommands, supportCards } from "./ordinary-commands";
import { ordinaryRevision } from "./ordinary-revision";

let tree: Tree;
let legacy: TestRepo;
let pilot: WorkingCopy;
let root: string, revision: string, version: string;
let cli: ReturnType<typeof packagedFixture>["cli"];
let fixtureDaemon: ReturnType<typeof packagedFixture>["fixtureDaemon"];
let stop: () => void;

beforeEach(() => {
  tree = createTree("pkg-entry-");
  legacy = repoWithOrigin("pkg-legacy-");
  pilot = legacy.clone("pilot");
  ({ root, revision, version, cli, fixtureDaemon, stop } = packagedFixture(tree, pilot));
  const fixture = createContextFixture();
  cpSync(join(fixture.project, "docs"), join(pilot.dir, "docs"), { recursive: true });
  fixture.cleanup();
});
afterEach(() => { stop?.(); legacy?.cleanup(); tree?.cleanup(); });

test("ordinary aliases and the main skill reach the shared spec workflow", () =>
  ordinaryCommands(pilot, legacy, { root, revision, version, cli, fixtureDaemon, stop }), 30000);

test("Spec Support records a scoped incident on the plugin board and follows it through recovery", () =>
  supportCards(pilot, legacy, { root, revision, cli, fixtureDaemon }), 60_000);

test("ordinary revision binds a second spec through save and independent pickup", () =>
  ordinaryRevision(pilot, legacy, { root, revision, version, cli, fixtureDaemon, stop },
    { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => new Date(), env: {} }), 60_000);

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

test("drained writer recovery requires fresh approval and preserves concurrent work", async () => {
  const { checkDrained } = await import("./writer-drained-fixture");
  const { isolatedRunner } = await import("./git-repo");
  await checkDrained(pilot, legacy, realpathSync(tree.root), { root, version, revision }, isolatedRunner);
}, 90_000);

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
