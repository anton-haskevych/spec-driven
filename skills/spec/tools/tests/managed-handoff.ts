import { expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedHandoff, type HandoffDeps, type HandoffRequest } from "../commands/managed-handoff";
import { managedOwnership, previewOwnership } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { claimDeps, claimPath, take, target } from "./claims-managed-fixture";
import { handoffRecoveryChecks } from "./handoff-recovery";
import { handoffIntentChecks } from "./handoff-intent";
import { managedEndChecks } from "./managed-end";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { routeGh, stubRunner } from "./stub-runner";
import { joinedFiles, type Writable } from "./tree";

interface Fixture extends Writable {
  dir: string;
  origin: string;
  git(...args: string[]): string;
  commitAll(subject: string): void;
}

const branch = "feat/alpha";
const ref = claimRef(target.spec, target.phase);
const note = "Pick up here.\n";
const notePath = "docs/specs/alpha/in-flight/phase-1.md";
const phase = phaseDoc({ handoff: { note, by: claimant.id, at: "2026-12-11T21:00:00Z" } });
const timeout = 60_000;

function prepare(repo: Fixture, runner: Runner, docs: HandoffRequest["docs"], joined: boolean): HandoffRequest["plan"] {
  repo.git("branch", "-m", "feat-setup");
  repo.git("checkout", "-q", "main");
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + (joined ? "\nboard:\n  record: on" : "") + "\n---\n");
  if (joined) joinedFiles(repo, [phase]);
  else {
    repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
    repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — work (phases/phase-1.md)\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "# Work\n");
  }
  repo.commitAll("project and plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  if (!joined) repo.write(notePath, note);
  repo.write("docs/specs/alpha/technical.md", "handoff\n");
  repo.write("src/alpha.ts", "code\n");
  repo.commitAll("handoff");
  if (!joined) return { kind: "files" };
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing origin");
  const seed = joinedDocs(target.spec, [phase], { layout: RECORD_LAYOUT });
  const files = Object.entries(seed).map(([path, value]) => ({ path, text: serializeDoc(value) }));
  const commit = port.commit({ kind: "absent" }, files, "join");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  return { kind: "joined", recordHead: commit.value };
}

async function setup(repo: Fixture, runner: Runner, docs: HandoffRequest["docs"], joined = false) {
  const plan = prepare(repo, runner, docs, joined);
  const dir = realpathSync(repo.dir);
  const actor = joined ? claimant : { ...claimant, source: claudeSource };
  const claims = claimDeps(dir, runner, true, actor);
  const head = repo.git("rev-parse", "HEAD");
  const tip = () => repo.git("ls-remote", "--refs", "origin", ref);
  const events: string[] = [];
  const deps: HandoffDeps = {
    ...claims, verifyWriter: (verify) => verify(),
    async read() {
      const observed = await claims.read();
      if (observed.ok) observed.value.worktrees = observed.value.worktrees.map((tree) => ({
        ...tree, branch: repo.git("branch", "--show-current"), head: repo.git("rev-parse", "HEAD"),
      }));
      return observed;
    },
    async endSession() {
      events.push("end");
      expect(tip()).toBe("");
      expect(existsSync(join(dir, claimPath))).toBeFalse();
      return { ok: true, value: true };
    },
  };
  expect(await managedOwnership(dir, take, deps)).toEqual({ ok: true, value: "taken" });
  const preview = await previewOwnership(dir, { ...target, action: "release" }, deps);
  if (!preview.ok) throw Error(preview.reason);
  const input: HandoffRequest = { ...target, expected: preview.value, plan, docs, defaultBranch: "main", head, note };
  const retained = () => {
    expect(tip()).toBe(preview.value.remote?.sha + "\t" + ref);
    expect(existsSync(join(dir, claimPath))).toBeTrue();
    expect(events).toEqual([]);
  };
  return { dir, input, deps, retained, events };
}

export function managedHandoffChecks(repo: () => Fixture, isolated: Runner) {
  const gh = stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]);
  const runner = routeGh(gh, isolated);
  for (const joined of [false, true]) {
    test.each(["main", "branch"] as const)("protected " + (joined ? "joined" : "file") + " handoff retries under docs %s", async (docs) => {
      await checkRetry(repo(), runner, docs, joined);
    }, timeout);
  }
  test("another spec's commits cannot leave with the handoff", async () => {
    const r = repo();
    const { dir, deps, input, retained } = await setup(r, runner, "main");
    r.write("docs/specs/beta/CLAUDE.md", "other session");
    r.commitAll("beta");
    input.head = r.git("rev-parse", "HEAD");
    const main = r.git("rev-parse", "main");
    expect(await managedHandoff(dir, input, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("other spec") });
    expect(r.git("--git-dir", r.origin, "rev-parse", "main")).toBe(main);
    expect(r.git("ls-remote", "--refs", "origin", "refs/heads/" + branch)).toBe("");
    retained();
  }, timeout);
  test("a stale record or note never falls back to the file plan", async () => {
    const r = repo();
    const { dir, deps, input, retained } = await setup(r, runner, "branch", true);
    expect((await managedHandoff(dir, { ...input, plan: { kind: "files" } }, deps)).ok).toBeFalse();
    expect((await managedHandoff(dir, { ...input, note: "other" }, deps)).ok).toBeFalse();
    const port = gitRecordPort(gitAt(dir, runner));
    if (!port || input.plan.kind !== "joined") throw Error("missing record");
    const old = { kind: "at", sha: input.plan.recordHead } as const;
    const change = { path: phaseDocPath("alpha", "1"), text: serializeDoc({ ...phase, pr: "B" }) };
    const commit = port.commit(old, [change], "phase moved");
    if (!commit.ok) throw Error(commit.reason);
    expect(port.push(commit.value, old).kind).toBe("pushed");
    expect(await managedHandoff(dir, input, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board plan") });
    expect(r.git("ls-remote", "--refs", "origin", "refs/heads/" + branch)).toBe("");
    retained();
  }, timeout);
  interruptedHandoffs(repo, runner);
  handoffRecoveryChecks(repo, runner, setup);
  handoffIntentChecks(repo, runner, setup);
  managedEndChecks(repo, runner, setup);
}

function interruptedHandoffs(repo: () => Fixture, runner: Runner) {
  test.each(["close", "release"])("queued board work during %s keeps ownership and session", async (stage) => {
    await checkQueue(repo(), runner, stage);
  }, timeout);
  test("a failed release withholds the verdict and keeps the session after publication", async () => {
    const r = repo();
    const { dir, deps, input, retained } = await setup(r, runner, "branch");
    const denied: Runner = { run(argv, options) {
      if (argv[1] === "push" && argv.includes(":" + ref)) return { code: 1, stdout: "", stderr: "refused" };
      return runner.run(argv, options);
    } };
    expect(await managedHandoff(dir, input, { ...deps, runner: denied })).toMatchObject({
      ok: false, reason: expect.stringContaining("claim lease refused"),
    });
    expect(r.git("--git-dir", r.origin, "rev-parse", branch)).toBe(input.head);
    retained();
  }, timeout);
  test("an apparent snapshot cannot hide a pending file note", async () => {
    const r = repo();
    const { dir, deps, input, retained } = await setup(r, runner, "main");
    r.commitAll("docs(spec): snapshot alpha");
    input.head = r.git("rev-parse", "HEAD");
    expect(await managedHandoff(dir, input, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("would differ") });
    expect(r.git("ls-remote", "--refs", "origin", "refs/heads/" + branch)).toBe("");
    retained();
  }, timeout);
}

async function checkRetry(repo: Fixture, runner: Runner, docs: HandoffRequest["docs"], joined: boolean) {
  const { dir, deps, input, retained, events } = await setup(repo, runner, docs, joined);
  const lost: Runner = { run(argv, options) {
    const result = runner.run(argv, options);
    return argv[1] === "push" && argv.includes("--atomic") ? { ...result, code: 1, stderr: "lost reply" } : result;
  } };
  expect(await managedHandoff(dir, input, { ...deps, runner: lost })).toMatchObject({ ok: false, reason: expect.stringContaining("retry") });
  retained();
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const main = remote("rev-parse", "main");
  expect(remote("rev-parse", branch)).toBe(input.head);
  expect(remote("show", (docs === "main" ? "main" : branch) + ":docs/specs/alpha/technical.md")).toBe("handoff");
  if (joined) expect(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1"))).handoff.note).toBe(note);
  else expect(remote("show", (docs === "main" ? "main" : branch) + ":" + notePath)).toBe(note.trim());
  expect(remote("ls-tree", "main", "--", "src/alpha.ts")).toBe("");
  expect(await managedHandoff(dir, input, deps)).toMatchObject({ ok: true, value: { kind: "unopened", branch } });
  expect(events).toEqual(["end"]);
  expect(repo.git("rev-parse", "HEAD")).toBe(input.head);
  expect(remote("rev-parse", "main")).toBe(main);
}

async function checkQueue(repo: Fixture, runner: Runner, stage: string) {
  const { dir, deps, input, retained } = await setup(repo, runner, "branch");
  let queued = false;
  const intercept: Runner = { run(argv, options) {
    const result = runner.run(argv, options);
    const trigger = stage === "close" ? argv[0] === "gh" : argv[1] === "ls-remote" && argv[2] === "--refs" && argv.includes(ref);
    if (!queued && trigger) {
      queued = true;
      queueIntent(outboxDir(join(dir, ".git")), { session: "earlier", command: "field", args: { spec: "alpha" } }, new Date());
    }
    return result;
  } };
  expect(await managedHandoff(dir, input, { ...deps, runner: intercept })).toMatchObject({ ok: false, reason: expect.stringContaining("queued") });
  expect(queued).toBeTrue();
  retained();
}
