import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { SETTINGS_FILE } from "../playbook/settings";
import { brief, dir, own, plan, planningRequest, quote, research, slug, stub } from "./planning-fixture";
import { hookDir } from "../hooks/codex-scope";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { JOINED_STUB, withSettings } from "./tree";
import { verifyPilotWorkspace } from "../runtime/pilot-workspace";
import { planningRefusal } from "../runtime/planning";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

let repo: TestRepo;
let pilot: WorkingCopy;
beforeEach(() => { repo = repoWithOrigin("pilot-workspace-"); pilot = repo.clone("pilot"); });
afterEach(() => repo?.cleanup());

test("separate clone of the same origin has its own common directory", () => {
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner)).toEqual({ ok: true, value: realpathSync(pilot.dir) });
});

test("a sibling worktree cannot serve as an isolated pilot", () => {
  const tree = repo.addWorktree("sibling", "feat/sibling");
  expect(verifyPilotWorkspace(tree.dir, repo.dir, isolatedRunner)).toMatchObject({ ok: false, reason: expect.stringContaining("common directory") });
  pilot.git("worktree", "add", "-q", "-b", "feat/extra", join(repo.root, "extra"));
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner)).toMatchObject({ ok: false, reason: expect.stringContaining("exclusive checkout") });
});

test("missing/relative paths, non-root cwd and failed Git evidence refuse", () => {
  const nested = join(pilot.dir, "nested");
  mkdirSync(nested);
  for (const [cwd, legacy] of [["relative", repo.dir], [pilot.dir, "relative"], [nested, repo.dir], ["/missing", repo.dir]]) {
    expect(verifyPilotWorkspace(cwd!, legacy!, isolatedRunner).ok).toBe(false);
  }
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, { run: () => ({ code: 1, stdout: "", stderr: "fixture Git failure" }) }).ok).toBe(false);
});

test("temporary resolve-docs siblings still share the pilot common directory", () => {
  pilot.git("worktree", "add", "-q", "-b", "spec-driven/resolve-docs-hidden", join(repo.root, "temporary"));
  expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner).ok).toBe(false);
});

test("a sole linked tree of a bare repository is not an independent checkout", () => {
  const linked = join(repo.root, "linked");
  repo.git("--git-dir", repo.origin, "worktree", "add", "--detach", linked, "main");
  expect(verifyPilotWorkspace(linked, repo.dir, isolatedRunner).ok).toBe(false);
});

const root = realpathSync(join(import.meta.dir, "../../../.."));
const open = "docs/specs/_backlog/cart-totals.md";
const closed = "docs/specs/_backlog/_closed/cart-totals.md";
const idea = `---\ntitle: Cart totals\npriority: p1\n---\n${quote}\n`;
let deps: CodexEntryDeps;
let commands: string[], cwd: string;

beforeEach(() => {
  cwd = realpathSync(pilot.dir);
  commands = [];
  deps = {
    checkPlanning: planningRefusal,
    env: { CODEX_THREAD_ID: own }, assets: { root, version: "test", revision: "expected" }, hookStateDir: repo.root,
    runner: { run(argv, options) {
      commands.push(argv.join(" "));
      return isolatedRunner.run(argv, options);
    } },
    now: () => "2026-12-11T22:00:00Z", observe: fixtureObserver({ [own]: nativeThread(own, cwd) }, []),
  };
});

function request(mode: string): CodexEntryRequest {
  return planningRequest(mode, root, cwd, repo.dir);
}

async function output(mode: string, ...command: string[]) {
  const result = await runCodexEntry({ ...request(mode), command: command.length ? command : undefined }, deps);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

test("capture, promote, prep and create share a native root and leave origin and the board untouched", async () => {
  const refs = () => pilot.git("--git-dir", repo.origin, "show-ref");
  const before = refs();
  expect(await output("idea")).toContain("No open idea");
  pilot.write(open, idea);
  expect(await output("idea", "doctor", slug)).toContain("clean (1 idea)");
  expect(await output("idea", "list", "table", "cart")).toContain("Cart totals");
  pilot.commitAll("captured");
  expect(await output("prep")).toContain(`Read ${open} first`);
  stub(pilot);
  mkdirSync(join(pilot.dir, "docs/specs/_backlog/_closed"));
  pilot.git("mv", open, closed);
  pilot.write(closed, idea.replace("priority:", `resolution: promoted → ${dir}/\npriority:`));
  const prep = await output("prep");
  expect(prep).toContain("stop for user confirmation");
  expect(prep).toContain("product-brief.md");
  expect(await output("prep", "graph", "files", "src/cart.ts")).toContain("No spec");
  pilot.commitAll("brief");
  research(pilot);
  pilot.commitAll("locked");
  const creating = await output("create");
  expect(creating).toContain("2026-12-11-craft-cart.md");
  expect(creating).toContain("phasing before writing");
  plan(pilot);
  expect(await output("create", "doctor", slug, "--file", "phases/phase-2-post.md")).toContain("clean (1 file)");
  expect(await output("create", "doctor", slug)).toContain("clean (1 spec)");
  const ready = await output("create", "ready", slug);
  expect(ready).toContain("PR A: phases 1");
  expect(ready).toContain("Task phases (no PR): 2");
  expect(ready).toContain("Waiting: 2");
  pilot.commitAll("plan");
  expect(pilot.git("show", "HEAD:" + closed)).toContain(quote);
  expect(pilot.git("show", "HEAD:" + dir + "/product-brief.md")).toBe(brief.trim());
  expect(refs()).toBe(before);
  expect(commands.some((command) => /\b(push|fetch|update-ref|commit|merge |checkout|pull|add)\b/.test(command))).toBe(false);
  expect(existsSync(hookDir(own, repo.root))).toBe(false);
  expect(existsSync(join(cwd, ".git/spec-board"))).toBe(false);
}, 30000);

test("existing plans refuse prep and create, including validation after commit", async () => {
  plan(pilot);
  for (const mode of ["prep", "create"]) expect(await runCodexEntry(request(mode), deps)).toMatchObject({
    ok: false, reason: expect.stringContaining("already exists"),
  });
  pilot.commitAll("existing");
  expect((await runCodexEntry({ ...request("create"), command: ["doctor", slug] }, deps)).ok).toBe(false);
});

test("seed and inherited research survive, but cannot replace implementation recon or the same thread", async () => {
  pilot.write(dir + "/seed.md", quote);
  pilot.write(dir + "/research/2026-12-11-wave-0-cart.md", "---\nlens: inherited\n---\n# Earlier\n");
  expect(await output("prep")).toContain("wave-0-cart");
  stub(pilot);
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
  research(pilot);
  for (const fromPrep of ["other", undefined]) expect((await runCodexEntry({ ...request("create"), fromPrep }, deps)).ok).toBe(false);
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
  pilot.commitAll("locked");
  expect(await output("create")).toContain("seed.md");
  pilot.write(dir + "/product-brief.md", "Different business decision");
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
});

test("a configured board, ambiguous settings, a joined stub and unresolved claims block planning", async () => {
  withSettings(repo);
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  rmSync(join(repo.dir, SETTINGS_FILE));
  pilot.write(SETTINGS_FILE, "---\nboard: { record: maybe }\n---\n");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  rmSync(join(cwd, SETTINGS_FILE));
  pilot.write(dir + "/progress.md", JOINED_STUB);
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  rmSync(join(cwd, dir, "progress.md"));
  pilot.write(".git/spec-board/claims/cart#2.json", "{");
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
});

test("a joined stub in the original checkout blocks planning even when absent from the pilot", async () => {
  const progress = dir + "/progress.md";
  repo.write(progress, JOINED_STUB);
  const blocked = { ok: false, reason: expect.stringContaining("board") };
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject(blocked);
  repo.commitAll("joined plan");
  rmSync(join(repo.dir, progress));
  expect(await runCodexEntry(request("create"), deps)).toMatchObject(blocked);
  expect(existsSync(join(cwd, progress))).toBe(false);
});

test("a local deletion cannot hide the published joined stub from planning", async () => {
  const progress = dir + "/progress.md";
  repo.write(progress, JOINED_STUB);
  repo.commitAll("joined plan");
  repo.git("push", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  for (const copy of [repo, pilot]) {
    copy.git("rm", progress);
    copy.commitAll("local removal");
  }
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
});

test("live origin evidence must still be available with the record absent and current settings present locally", async () => {
  withSettings(repo);
  repo.commitAll("board");
  repo.git("push", "origin", "main");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  pilot.git("pull", "--ff-only", "origin", "main");
  pilot.git("rm", SETTINGS_FILE);
  pilot.commitAll("disable locally");
  expect(await runCodexEntry(request("idea"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  pilot.git("remote", "set-url", "origin", join(repo.root, "missing"));
  expect(await runCodexEntry(request("idea"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("cannot verify") });
});

test("remote, cached and queued records each stop file planning even with no settings", async () => {
  const head = pilot.git("rev-parse", "HEAD");
  pilot.git("--git-dir", repo.origin, "update-ref", "refs/spec-claims/cart-totals/1", head);
  expect(await runCodexEntry(request("prep"), deps)).toMatchObject({ ok: false, reason: expect.stringContaining("claim") });
  pilot.git("--git-dir", repo.origin, "update-ref", "-d", "refs/spec-claims/cart-totals/1");
  pilot.git("--git-dir", repo.origin, "update-ref", RECORD_REF, head);
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  pilot.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
  pilot.git("update-ref", RECORD_TRACKING_REF, head);
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  pilot.git("update-ref", "-d", RECORD_TRACKING_REF);
  pilot.write(".git/spec-board/outbox/1.json", "{");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("remote-free pilot checks local settings again after discovery and rejects linked paths", async () => {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  expect(await output("prep")).toContain("File-backed local planning");
  const observe = deps.observe;
  deps.observe = async (input) => { withSettings(pilot); return observe(input); };
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  deps.observe = observe;
  rmSync(join(cwd, SETTINGS_FILE));
  symlinkSync(repo.dir, join(cwd, dir));
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("implementation alone cannot stand in for the craft lock", async () => {
  stub(pilot);
  research(pilot);
  pilot.write(dir + "/research/2026-12-11-craft-cart.md", "---\nlens: craft\n---\n");
  pilot.commitAll("partial");
  expect(await output("prep")).toContain("craft-cart.md");
  expect((await runCodexEntry(request("create"), deps)).ok).toBe(false);
});

test("an unstaged deletion cannot hide staged board settings or a joined stub", async () => {
  withSettings(repo);
  repo.git("add", SETTINGS_FILE);
  rmSync(join(repo.dir, SETTINGS_FILE));
  expect((await runCodexEntry(request("idea"), deps)).ok).toBe(false);
  repo.git("rm", "--cached", SETTINGS_FILE);
  pilot.write(dir + "/progress.md", JOINED_STUB);
  pilot.git("add", dir);
  rmSync(join(cwd, dir, "progress.md"));
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});

test("the original checkout cannot hide a file plan or unresolved claim from a new target", async () => {
  repo.write(".git/spec-board/claims/cart#2.json", "{");
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
  rmSync(join(repo.dir, ".git/spec-board/claims/cart#2.json"));
  plan(repo);
  expect((await runCodexEntry(request("prep"), deps)).ok).toBe(false);
});
