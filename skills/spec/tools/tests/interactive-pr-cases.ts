import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { githubHeldPrReader } from "../launch/held-pr-reader";
import { preparePr } from "../launch/interactive-hold";
import { proposal } from "../launch/interactive-request-approval";
import { privateHost } from "../launch/private-pr";
import type { Runner } from "../core/run";
import { checkHeldReceiver } from "./held-receiver-git";
import { interactivePrFixture } from "./interactive-pr-fixture";
import { snapshotFixture } from "./managed-tree-fixture";

function projectFixture(runner: Runner) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "interactive-pr-")));
  const source = join(root, "source"), project = join(root, "project"), trees = join(root, "trees"), path = join(trees, "alpha");
  const branch = "feat/alpha-pr-a";
  function git(cwd: string, ...args: string[]) {
    const result = runner.run(["git", ...args], { cwd, env: { GIT_ALLOW_PROTOCOL: "file" } });
    if (result.code) throw Error(result.stderr);
    return result.stdout.trim();
  }
  function write(file: string, text: string) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  function commit(mark: string) {
    const dir = join(source, "docs/specs/alpha");
    write(join(dir, "CLAUDE.md"), "---\nstatus: active\nowner: spec-tests\n---\n");
    write(join(dir, "progress.md"), "- [" + mark + "] Phase 1 — Work → `phases/phase-1.md`\n");
    write(join(dir, "phases/phase-1.md"), "---\npr: A\n---\n- [" + mark + "] item\n");
    git(source, "add", "docs", ...(mark === "x" ? ["infra"] : []));
    git(source, "commit", "-qm", "phase " + mark);
    return git(source, "rev-parse", "HEAD");
  }
  git(root, "init", "-q", "-b", "main", source);
  write(join(source, "docs/specs/_playbook/settings.md"), [
    "---", "pr: { ship: hold-for-review, merge: squash }", "checks: { external: [External] }",
    "deploy: { paths: ['infra/**'], gate: release }", "---", "",
  ].join("\n"));
  const base = commit(" ");
  git(source, "switch", "-qc", branch);
  write(join(source, "infra/change"), "changed");
  const head = commit("x");
  git(source, "switch", "-q", "main");
  git(root, "clone", "--no-local", "-q", source, project);
  git(project, "config", "user.name", "spec-tests");
  write(join(project, ".git/spec-board/writer-floor.json"), JSON.stringify({ generation: "fixture" }));
  write(join(project, ".git/spec-driven/local.md"), "---\nworktrees:\n  root: " + JSON.stringify(trees) + "\n---\n");
  git(project, "worktree", "add", "-q", "--no-track", "-b", branch, path, "origin/" + branch);
  const snapshot = snapshotFixture({ root, cleanup: () => rmSync(root, { recursive: true, force: true }) });
  return { root, project, path, head, branch, base, snapshot, refs: () => git(source, "show-ref"), git };
}

export function interactivePrCases(runner: Runner) {
  describe("private interactive PR controller", () => {
    let repo: ReturnType<typeof projectFixture>;
    beforeAll(() => { repo = projectFixture(runner); });
    beforeEach(() => repo.snapshot.restore());
    afterAll(() => repo.snapshot.cleanup());

    test("only the original witnessed receiver counts during held reconciliation", () =>
      checkHeldReceiver(interactivePrFixture(repo, runner, true, true)), 60000);

    test("approval bytes match the reserved held target including installation", async () => {
      const f = interactivePrFixture(repo, runner, true, true);
      const text = f.command.join(" ");
      const host = privateHost(f.ports, text);
      if (!host) throw Error("missing private host");
      const prepared = await preparePr(host, { stage: "question", text, spec: "alpha", phase: "A", hold: true },
        githubHeldPrReader(repo.project, f.ports.board.asyncRunner));
      if (!prepared) throw Error("missing approved PR");
      expect(await f.reply()).toMatchObject({ acknowledged: true });
      const rows = f.reservations();
      const saved = rows.ok && rows.value[0];
      if (!saved) throw Error("reservation missing");
      expect(saved.target).toEqual(prepared.pin.target);
      expect(JSON.stringify(saved.target)).toBe(JSON.stringify(prepared.pin.target));
      expect(f.capture.question).toBe(proposal(prepared.snapshot, saved.target));
    }, 60000);
    decisions(() => repo, runner);
    refusals(() => repo, runner);
    reconciliation(() => repo, runner);
  });
}

type Repo = ReturnType<typeof projectFixture>;
type Fixture = ReturnType<typeof interactivePrFixture>;

function assertTurn(repo: Repo, f: Fixture, hold: boolean) {
  expect(f.turns()).toHaveLength(1);
  const input = f.turns()[0]!.params.input;
  if (!Array.isArray(input) || typeof input[0]?.text !== "string") throw Error("missing message");
  const skill = join(f.ports.installation.candidate.root, "skills/spec/SKILL.md");
  expect(JSON.parse(input[0].text.split("\n")[1])).toMatchObject({
    request: "babysit alpha A" + (hold ? " hold" : ""), prNumber: 875, group: "A", hold,
    branch: repo.branch, commit: repo.head, cwd: repo.path, skill,
  });
  expect(input[1]).toEqual({ type: "skill", name: "spec", path: skill });
  expect(f.terminal.calls).toBeEmpty();
}

async function verifyHeldFix(repo: Repo, f: Fixture, proof: ReturnType<typeof f.prepareReceiver>) {
  const { path, head, branch, git } = repo;
  const hold = { kind: "held-status", deliveredHead: head, hold: true };
  expect(await f.status(proof)).toMatchObject({ ok: true, value: { ...hold, currentHead: head, advanced: false } });
  writeFileSync(join(path, "fix.ts"), "fix");
  git(path, "add", "fix.ts");
  git(path, "commit", "-qm", "separate fix");
  const fixed = git(path, "rev-parse", "HEAD");
  git(join(repo.root, "source"), "fetch", "-q", path, branch + ":" + branch);
  const { last, pr } = f.records;
  last.oid = pr.headRefOid = pr.headRef.target.oid = fixed;
  const advanced = { ...hold, currentHead: fixed, advanced: true };
  expect(await f.status(proof)).toMatchObject({ ok: true, value: { ...advanced, review: "unknown" } });
  pr.latestOpinionatedReviews.nodes[0]!.commit.oid = fixed;
  expect(await f.status(proof)).toMatchObject({ ok: true, value: { ...advanced, review: "approved", state: "green" } });
  expect(f.merge.attempts).toBeEmpty();
}

function decisions(current: () => Repo, runner: Runner) {
  for (const [scenario, approved, explicit, hold] of [
    ["approved review overrides project hold", true, false, false],
    ["configured hold", false, false, true],
    ["explicit hold survives approved review", true, true, true],
  ] as const) test(scenario, async () => {
    const repo = current();
    const f = interactivePrFixture(repo, runner, approved, explicit);
    const before = repo.refs();
    expect(await f.reply()).toMatchObject({ ok: false, status: "pending", acknowledged: true });
    expect(f.capture.question).toContain(repo.head);
    expect(f.capture.question).toContain(hold ? "hold for review" : "auto mode");
    assertTurn(repo, f, hold);
    const proof = f.prepareReceiver();
    expect(await f.run("reconcile")).toMatchObject({ ok: false, status: "pending" });
    expect(f.merge.attempts).toBeEmpty();
    expect(await f.run("receive")).toMatchObject({ ok: true, value: { kind: "witnessed" } });
    const outcome = hold ? { kind: "held" } : { kind: "closed", number: 875, head: repo.head, method: "squash", deployGate: "release" };
    expect(await f.run("reconcile")).toMatchObject({ ok: true, value: { kind: "observed", target: { hold }, outcome } });
    expect(f.merge.attempts).toEqual(hold ? [] : [f.merge.state.grant!]);
    expect(repo.refs()).toBe(before);
    expect(repo.git(repo.path, "rev-parse", "HEAD")).toBe(repo.head);
    expect(repo.git(repo.path, "status", "--porcelain")).toBe("");
    if (explicit) await verifyHeldFix(repo, f, proof);
  }, 60_000);
}

function refusals(current: () => Repo, runner: Runner) {
  for (const scenario of ["missing", "busy", "stale checks", "dirty"]) test(scenario, async () => {
    const repo = current();
    const f = interactivePrFixture(repo, runner);
    if (scenario === "missing") repo.git(repo.project, "worktree", "remove", repo.path);
    if (scenario === "busy") f.sessions.push({ ...f.idle, status: "busy" });
    if (scenario === "stale checks") f.records.last.oid = repo.base;
    if (scenario === "dirty") writeFileSync(join(repo.path, "unexpected"), "keep");
    expect(await f.run()).toMatchObject({ ok: false, status: "blocked" });
    expect(f.codex.calls).toBeEmpty();
    expect(f.terminal.calls).toBeEmpty();
    expect(f.merge.attempts).toBeEmpty();
    expect(f.reservations()).toEqual({ ok: true, value: [] });
  }, 60_000);

  for (const scenario of ["absent", "busy", "duplicate", "competitor", "stale", "revoked"]) {
    test("reserved refresh rejects " + scenario, async () => {
      const repo = current();
      const f = interactivePrFixture(repo, runner, true);
      f.codex.events.after = method => {
        if (method !== "thread/read") return;
        if (scenario !== "absent") f.sessions.push(f.idle);
        if (scenario === "busy") f.idle.status = "busy";
        if (scenario === "duplicate") f.sessions.push(f.idle);
        if (scenario === "competitor") f.sessions.push({ ...f.idle, ref: { ...f.idle.ref, id: "other" } });
        if (scenario === "stale") f.records.last.oid = repo.base;
        if (scenario === "revoked") f.capture.answer = "stop";
      };
      expect(await f.reply()).toMatchObject({ ok: false, status: "pending", acknowledged: false });
      expect(f.codex.calls.map(c => c.method)).toContain("thread/read");
      expect(f.turns()).toBeEmpty();
      expect(f.reservations()).toMatchObject({ ok: true, value: [{ target: { commit: repo.head } }] });
      expect(f.merge.attempts).toBeEmpty();
    }, 60_000);
  }
}

function reconciliation(current: () => Repo, runner: Runner) {
  for (const scenario of ["deployment", "lost reply", "grant", "review", "changed hold"]) {
    test("reconcile protects " + scenario, async () => {
      const repo = current();
      const f = interactivePrFixture(repo, runner, scenario !== "changed hold");
      expect(await f.reply()).toMatchObject({ acknowledged: true });
      f.prepareReceiver();
      expect(await f.run("receive")).toMatchObject({ ok: true });
      if (scenario === "deployment") f.merge.state.deployed = repo.base;
      if (scenario === "lost reply") f.merge.state.lost = true;
      if (scenario === "grant") f.merge.state.grant!.delivery.root.firstTurn = "another";
      if (scenario === "review") f.unresolved();
      if (scenario === "changed hold") {
        f.records.pr.reviewDecision = "APPROVED";
        f.records.pr.latestOpinionatedReviews.nodes.push({ state: "APPROVED", author: { login: "reviewer" }, commit: { oid: repo.head } });
        f.records.pr.latestOpinionatedReviews.totalCount = 1;
      }
      const attempted = scenario === "deployment" || scenario === "lost reply";
      const result = await f.run("reconcile");
      if (scenario === "changed hold") {
        expect(result).toMatchObject({ ok: false, status: "pending" });
        expect(f.reservations()).toMatchObject({ ok: true, value: [{ target: { hold: true, commit: repo.head } }] });
      } else expect(result).toMatchObject({ value: { outcome: { kind: attempted ? "pending" : "blocked" } } });
      expect(await f.run("reconcile")).toMatchObject({ ok: false, status: "pending" });
      expect(f.turns()).toHaveLength(1);
      expect(f.merge.attempts).toHaveLength(attempted ? 1 : 0);
    }, 60_000);
  }
}
