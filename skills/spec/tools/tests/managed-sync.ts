import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedHandoff } from "../commands/managed-handoff";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
import { managedSync, type SyncRequest } from "../commands/managed-sync";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { handoffScope, preparePublication, sendPublication } from "../publish/managed-handoff";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { claimDeps, claimPath, take, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { routeGh, stubRunner } from "./stub-runner";
import { joinedFiles, withSettings } from "./tree";

const branch = "feat/alpha";
const note = "first pickup\n";
const file = "docs/specs/alpha/in-flight/phase-1.md";
const ref = claimRef(target.spec, target.phase);
const timeout = 60_000;

function plan(r: TestRepo, runner: Runner, joined: boolean): SyncRequest["plan"] {
  r.git("branch", "-m", "fixture-setup");
  r.git("checkout", "-q", "main");
  const phase = phaseDoc({ handoff: { note, at: "2026-12-11T21:00:00Z", by: claimant.id } });
  if (joined) {
    withSettings(r);
    joinedFiles(r, [phase]);
  } else {
    r.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
    r.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — work (phases/phase-1.md)\n");
    r.write("docs/specs/alpha/phases/phase-1.md", "# Work\n");
  }
  r.commitAll("plan");
  r.git("push", "-q", "origin", "main");
  r.git("checkout", "-q", "-b", branch);
  r.write("src/feature.ts", "feature only\n");
  if (joined) r.write("docs/specs/alpha/technical.md", "shipped\n");
  else r.write(file, note);
  r.commitAll("first");
  if (!joined) return { kind: "files" };
  const port = gitRecordPort(gitAt(r.dir, runner));
  if (!port) throw Error("missing origin");
  const seed = joinedDocs(target.spec, [phase], { layout: RECORD_LAYOUT });
  const files = Object.entries(seed).map(([path, value]) => ({ path, text: serializeDoc(value) }));
  const commit = port.commit({ kind: "absent" }, files, "join");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  return { kind: "joined", recordHead: commit.value };
}

async function published(r: TestRepo, runner: Runner, joined = false) {
  const source = plan(r, runner, joined);
  const dir = realpathSync(r.dir);
  const git = gitAt(dir, runner);
  const claims = claimDeps(dir, runner);
  const remote = (...args: string[]) => r.git("--git-dir", r.origin, ...args);
  const head = r.git("rev-parse", "HEAD");
  const deps: OwnershipDeps = {
    ...claims, verifyWriter: (verify) => verify(),
    async read() {
      const inputs = await claims.read();
      if (!inputs.ok) return inputs;
      inputs.value.base.sha = remote("rev-parse", "main");
      inputs.value.worktrees = inputs.value.worktrees.map((tree) => ({ ...tree, branch, head: r.git("rev-parse", "HEAD") }));
      return inputs;
    },
  };
  expect(await managedOwnership(dir, take, deps)).toEqual({ ok: true, value: "taken" });
  const preview = await previewOwnership(dir, { ...target, action: "release" }, deps);
  if (!preview.ok) throw Error(preview.reason);
  const input: SyncRequest = {
    ...target, head, main: remote("rev-parse", "main"), note, plan: source, docs: "main", defaultBranch: "main", expected: preview.value,
  };
  const scope = handoffScope(git, dir, input, new Date());
  if (!scope.ok) throw Error(scope.reason);
  const first = preparePublication(git, scope.value);
  if (!first.ok || !first.value.publish) throw Error("no first publication");
  expect(sendPublication(git, scope.value, head, first.value).ok).toBeTrue();
  input.main = first.value.publish;
  const retained = () => {
    expect(preview.value.remote?.sha).toBe(remote("rev-parse", ref));
    expect(JSON.parse(readFileSync(join(dir, claimPath), "utf8"))).toEqual(preview.value.local?.record);
  };
  return { dir, git, deps, input, scope: scope.value, remote, retained };
}

export function managedSyncChecks(repo: () => TestRepo, isolated: Runner) {
  const gh = stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]);
  const runner = routeGh(gh, isolated);
  test("managed sync links the published snapshot before editing a note a second time", async () => {
    const r = repo();
    const { dir, git, deps, input, scope, remote, retained } = await published(r, runner);
    const edit = () => { r.write(file, "second\n"); r.commitAll("second"); };
    r.git("checkout", "-qb", "without-sync");
    edit();
    expect(preparePublication(git, scope)).toMatchObject({ ok: false, reason: expect.stringContaining("diverged on main") });
    r.git("checkout", "-q", branch);
    const sync = await managedSync(dir, input, deps);
    expect(sync).toEqual({ ok: true, value: remote("rev-parse", branch) });
    expect(r.git("show", "-s", "--format=%P", "HEAD")).toBe(input.head + " " + input.main);
    expect(r.git("rev-parse", "HEAD^{tree}")).toBe(r.git("rev-parse", input.head + "^{tree}"));
    expect(remote("rev-parse", "main")).toBe(input.main);
    retained();
    edit();
    const second = { ...input, head: r.git("rev-parse", "HEAD"), note: "second\n" };
    const result = await managedHandoff(dir, second, { ...deps, endSession: async () => ({ ok: true, value: true }) });
    expect(result).toMatchObject({ ok: true });
    expect(remote("show", "main:" + file)).toBe("second");
    expect(remote("ls-tree", "main", "--", "src/feature.ts")).toBe("");
  }, timeout);
  test("managed sync preserves a joined note and refuses stale or redundant sync", async () => {
    const r = repo();
    const { dir, input, deps, retained, remote } = await published(r, runner, true);
    expect((await managedSync(dir, { ...input, plan: { kind: "files" } }, deps)).ok).toBeFalse();
    expect((await managedSync(dir, { ...input, note: "other" }, deps)).ok).toBeFalse();
    expect(remote("rev-parse", branch)).toBe(input.head);
    const synced = await managedSync(dir, input, deps);
    expect(synced).toEqual({ ok: true, value: r.git("rev-parse", "HEAD") });
    const head = remote("rev-parse", branch);
    expect((await managedSync(dir, { ...input, head }, deps)).ok).toBeFalse();
    expect(remote("rev-parse", branch)).toBe(head);
    retained();
  }, timeout);
  interruptedSync(repo, runner);
  lateSync(repo, runner);
}

function interruptedSync(repo: () => TestRepo, runner: Runner) {
  test.each(["different note", "other spec", "reverted code"])("managed sync refuses main with %s", async (change) => {
    const r = repo();
    const { dir, input, deps, remote, retained } = await published(r, runner);
    r.git("checkout", "-qb", "concurrent", input.main);
    const path = change === "different note" ? file : change === "other spec" ? "docs/specs/b/CLAUDE.md" : "code.ts";
    r.write(path, "different\n");
    r.commitAll("other work");
    if (change === "reverted code") r.git("revert", "--no-edit", "HEAD");
    r.git("push", "-q", "origin", "HEAD:main");
    input.main = r.git("rev-parse", "HEAD");
    r.git("checkout", "-q", branch);
    expect((await managedSync(dir, input, deps)).ok).toBeFalse();
    expect(r.git("rev-parse", "HEAD")).toBe(input.head);
    expect(remote("rev-parse", branch)).toBe(input.head);
    expect(remote("rev-parse", "main")).toBe(input.main);
    retained();
  }, timeout);
  test("managed sync rechecks the generation before pushing and refuses hidden local edits", async () => {
    const r = repo();
    const { dir, input, deps, remote, retained } = await published(r, runner);
    let prepared = false;
    const intercepted: Runner = { run(argv, options) {
      const result = runner.run(argv, options);
      if (argv.includes("commit-tree")) prepared = true;
      return result;
    } };
    const stale = await managedSync(dir, input, { ...deps, runner: intercepted,
      verifyWriter: (verify) => prepared ? { ok: false, reason: "stale generation" } : verify() });
    expect(stale).toEqual({ ok: false, reason: "stale generation" });
    const expected = structuredClone(input.expected);
    if (!expected.local) throw Error("missing local claim");
    expected.local = { ...expected.local, record: { ...expected.local.record, claimGeneration: "stale" } };
    expect((await managedSync(dir, { ...input, expected }, deps)).ok).toBeFalse();
    r.git("update-index", "--skip-worktree", file);
    r.write(file, "keep local note");
    expect((await managedSync(dir, input, deps)).ok).toBeFalse();
    expect(readFileSync(join(dir, file), "utf8")).toBe("keep local note");
    expect(remote("rev-parse", branch)).toBe(input.head);
    expect(r.git("rev-parse", "HEAD")).toBe(input.head);
    retained();
  }, timeout);
}

function lateSync(repo: () => TestRepo, runner: Runner) {
  test.each(["parents", "tree"])("managed sync refuses a generated commit with different %s", async change => {
    const r = repo();
    const { dir, input, deps, remote, retained } = await published(r, runner);
    const tree = (change === "tree" ? input.main : input.head) + "^{tree}";
    const parents = change === "parents" ? [input.main, input.head] : [input.head, input.main];
    const other = r.git("commit-tree", tree, ...parents.flatMap(sha => ["-p", sha]), "-m", "other sync");
    const writes: string[] = [];
    const intercept: Runner = { run(argv, options) {
      if (argv[1] === "push") writes.push(argv.join(" "));
      if (argv.includes("commit-tree")) return { code: 0, stdout: other + "\n", stderr: "" };
      return runner.run(argv, options);
    } };
    expect(await managedSync(dir, input, { ...deps, runner: intercept })).toMatchObject({ ok: false, reason: "cannot verify sync commit" });
    expect(writes).toBeEmpty();
    expect(remote("rev-parse", branch)).toBe(input.head);
    expect(r.git("rev-parse", "HEAD")).toBe(input.head);
    retained();
  }, timeout);

  test.each(["main", "branch", "rewind", "deletion", "local edit", "lost reply", "writer"])("managed sync preserves work on late %s", async (event) => {
    const r = repo();
    const { dir, input, deps, remote, retained } = await published(r, runner);
    let pushed = false;
    let changed = "";
    const intercept: Runner = { run(argv, options) {
      if (argv[1] !== "push") return runner.run(argv, options);
      pushed = true;
      if (event === "deletion") remote("update-ref", "-d", "refs/heads/" + branch, input.head);
      if (event === "rewind") {
        changed = remote("rev-parse", input.head + "^");
        remote("update-ref", "refs/heads/" + branch, changed, input.head);
      }
      if (event === "branch" || event === "main") {
        const ref = event === "main" ? "main" : branch;
        changed = remote("commit-tree", ref + "^{tree}", "-p", ref, "-m", "concurrent");
        remote("update-ref", "refs/heads/" + ref, changed, remote("rev-parse", ref));
      }
      const result = runner.run(argv, options);
      if (event === "local edit") r.write("existing.txt", "keep");
      return event === "lost reply" ? { ...result, code: 1 } : result;
    } };
    const result = await managedSync(dir, input, { ...deps, runner: intercept,
      verifyWriter: (verify) => pushed && event === "writer" ? { ok: false, reason: "stale generation" } : verify() });
    expect(pushed).toBeTrue();
    expect(result.ok).toBeFalse();
    expect(r.git("rev-parse", "HEAD")).toBe(input.head);
    if (event === "local edit") expect(readFileSync(join(dir, "existing.txt"), "utf8")).toBe("keep");
    expect(remote("rev-parse", "main")).toBe(event === "main" ? changed : input.main);
    if (event === "deletion" || event === "rewind") {
      expect(remote("for-each-ref", "--format=%(objectname)", "refs/heads/" + branch)).toBe(changed);
      expect(remote("show", "main:" + file)).toBe(note.trim());
      expect(readFileSync(join(dir, file), "utf8")).toBe(note);
    } else if (event === "branch") expect(remote("rev-parse", branch)).toBe(changed);
    else expect(remote("rev-parse", branch + "^1")).toBe(input.head);
    retained();
  }, timeout);
}
