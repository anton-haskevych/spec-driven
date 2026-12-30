import { expect } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gitRemotePort } from "../claims/remote";
import { gitAt } from "../core/git";
import { claimsOf } from "../claims/claim-store";
import { launchWorker } from "../commands/crew/launch-worker";
import { tickCrew } from "../commands/crew/tick-crew";
import { cloudOn } from "../commands/crew/worker-hosts";
import type { Runner, AsyncRunner } from "../core/run";
import { takeTurn } from "../crew/coordinator-turn";
import { projectCrews } from "../crew/project-crews";
import type { CrewRun } from "../crew/rules/crews";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { crewDepsOn, forbiddenCloud } from "./crew-fake-deps";
import { isolatedAsyncRunner, isolatedRunner, workingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedRepo } from "./joined-repo";
import { cardDoc, phaseDoc } from "./record-factories";
import { lookHere, sendHere, sendsHere } from "./send-here";
import { cannedGh } from "./stub-runner";

export const integration = "feat/alpha", lane = "feat/alpha-pr-c";
export const phase = "docs/specs/alpha/phases/phase-2.md";

function staleIntegration() {
  const repo = joinedRepo("spec-cloud-lane-", [phaseDoc({ id: "2", pr: "C" })],
    { layout: 5, specBranch: { cutFrom: "a".repeat(40), shipAlone: [] } }, cardDoc({ coveredBy: ["alpha"] }));
  repo.git("rm", "-q", phase);
  repo.write("docs/specs/alpha/reviews/approved.md", "# Review\n");
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\ncloud:\n  ready: setup.sh\n---\n");
  repo.write("setup.sh", "bun install\n");
  repo.commitAll("before phase two");
  const shared = repo.addWorktree("integration", integration);
  shared.write("docs/specs/alpha/ledger/INDEX.md", "# Ledger\n- `decision-lane.md` — [general] — integration guidance\n");
  shared.commitAll("integration guidance");
  shared.git("push", "-q", "origin", integration);
  repo.write(phase, "# Phase 2\n\n**Goal:** build on the new prerequisite.\n");
  repo.write("prerequisite", "ready");
  repo.commitAll("complete prerequisite and add phase two");
  repo.git("push", "-q", "origin", "main");
  return { repo, shared };
}

export function existingLane({ repo, shared }: ReturnType<typeof cloudLane>) {
  const dir = join(repo.root, "saved");
  repo.git("worktree", "add", "-q", "-b", lane, dir, integration);
  const folder = workingCopy(dir);
  folder.write("local", "keep");
  folder.commitAll("local work");
  const other = repo.clone("other");
  other.git("checkout", "-q", "-b", lane, "origin/" + integration);
  other.write("remote", "keep");
  other.commitAll("remote work");
  other.git("push", "-q", "origin", lane);
  shared.write("later", "keep");
  shared.commitAll("new integration work");
  shared.git("push", "-q", "origin", integration);
  return folder;
}

function pushToMain({ repo }: ReturnType<typeof cloudLane>, name: string) {
  const other = repo.clone(name);
  other.write(name, "landed");
  other.commitAll(name);
  other.git("push", "-q", "origin", "HEAD:main");
  return other.git("rev-parse", "HEAD");
}

// Another command brings a newer main after this one asked for it. Answers with that one.
export function mainMovesWhileRead(it: ReturnType<typeof cloudLane>) {
  const { runner } = it.deps;
  let brought = "", placed = false;
  it.deps.runner = { run(args, options) {
    placed ||= args.includes("push") && args.some(arg => arg.includes(":refs/spec-claims/"));
    if (placed && !brought && args.includes("update-ref") && args.includes("refs/remotes/origin/main")) {
      brought = pushToMain(it, "meanwhile");
      it.repo.git("fetch", "-q", "origin", "+refs/heads/main:refs/remotes/origin/main");
    }
    return runner.run(args, options);
  } };
  return () => brought;
}

export function changeAtCut(it: ReturnType<typeof cloudLane>, change: "owner" | "integration" | "unreadable" | "main") {
  const runner = it.deps.runner;
  let cut = false;
  it.deps.runner = { run(args, options) {
    if (cut && change === "unreadable" && args.includes("ls-remote")) return { code: 1, stdout: "", stderr: "connection lost" };
    const result = runner.run(args, options);
    if (!cut && args.includes("push") && args.some(arg => arg.includes(":refs/heads/cloud/")) && !result.code) {
      cut = true;
      if (change === "integration") {
        it.shared.commitAll("another worker finished");
        it.shared.git("push", "-q", "origin", integration);
      } else if (change === "main") pushToMain(it, "again");
      else if (change === "owner") {
        const remote = gitRemotePort(gitAt(it.repo.dir, isolatedRunner))!;
        const prior = valueOf(remote.fetch())[0]!;
        const next = valueOf(remote.prepare({ holder: prior.holder, claim: { ...prior.claim, sessionId: "new-owner" } }));
        if (remote.push(next, { kind: "at", sha: prior.sha }).kind !== "pushed") throw Error("claim replacement failed");
      }
    }
    return result;
  } };
}

export function arrival(it: ReturnType<typeof cloudLane>, branch: string) {
  const worker = it.repo.clone("worker");
  worker.git("checkout", "-q", branch);
  worker.commitAll("Arrive\n\nSpec-Session: session_Lane");
  worker.git("push", "-q", "origin", "HEAD");
  return async () => {
    worker.write("finished", "work");
    worker.commitAll("Finish\n\nChecks passed\n\nSpec-Task: 2.1\nSpec-State: done");
    worker.git("push", "-q", "origin", "HEAD");
    const task = worker.git("rev-parse", "HEAD");
    await it.tick();
    const held = it.remote(integration);
    worker.write("docs/specs/alpha/ledger/decision-lane.md", "---\nkind: decision\napplies-to: [general]\ncreated: 2026-12-25T12:00:00Z\n---\n# Integration guidance\n");
    worker.commitAll("Restore missing ledger entry\n\nChecks passed after repair\n\nSpec-Ack: 1\nSpec-State: done");
    worker.git("push", "-q", "origin", "HEAD");
    const result = await it.tick();
    return { task, held, tip: worker.git("rev-parse", "HEAD"), result };
  };
}

export function cloudLane(lostReply = false, codex = false) {
  const { repo, shared } = staleIntegration();
  const home = hubFolder(), saved = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  const root = realpathSync(repo.dir), claudeHome = join(repo.root, "claude");
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  const hub = home.open();
  valueOf(takeTurn(hub, "test", Date.now() + 86400000));
  const crews = valueOf(projectCrews(hub, root, isolatedRunner, Date.now));
  const run: CrewRun = { id: "crew", project: crews.project, commonDir: crews.commonDir, spec: "alpha", overseer: codex ? "codex-lead" : "s-overseer",
    runner: "spec-tests", state: "running", workers: 0, babysitters: 0, startedAt: 0 };
  valueOf(crews.store.change(all => ({ ok: true, value: { ...all, runs: [run] } })));
  const rows = () => crews.store.read().workers.filter(w => w.cloud);
  const claims = () => valueOf(claimsOf(hub, crews.project));
  const remote = (branch: string) => repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/" + branch);
  const sent: { prompt: string; phase: string; cloud: string; shared: string; owner?: string }[] = [];
  const messages: string[] = [];
  const cloud = cloudOn({}, { run: async argv => {
    const worker = rows().at(-1)!;
    sent.push({ prompt: argv.at(-1)!, phase: remote(lane), cloud: remote(worker.cloud!.branch), shared: remote(integration), owner: claims()[0]?.session });
    return lostReply ? { text: "", end: "too long" } : { text: "View: https://claude.ai/code/session_Lane\n", end: "enough" };
  } }, { run: async args => {
    messages.push(args[2]!);
    return { code: 0, stdout: "Sent to cloud session", stderr: "" };
  } });
  const runner: Runner = { run: (args, options) => args[0] === "claude" ? { code: 1, stdout: "", stderr: "offline" } : isolatedRunner.run(args, options) };
  const git = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);
  const asyncRunner: AsyncRunner = { run: async (args, options) => args[0] === "claude" ? runner.run(args, options) : git.run(args, options) };
  const world = { runner, claudeHome, asyncRunner };
  const deps = Object.assign(crewDepsOn(runner, { ...world, now: () => new Date(), env: codex ? { CODEX_THREAD_ID: "lead", CODEX_HOME: repo.root } : { CLAUDE_CODE_SESSION_ID: run.overseer, CODEX_HOME: repo.root },
    place: (spec, target, options) => placeTree({ spec, phase: target, ...options }, placeDepsFor(root, { ...world, env: {}, home: repo.root })) }), { seams: sendsHere(runner) });
  deps.hosts = { ...deps.hosts, "claude-cloud": cloud };
  return { repo, shared, crews, rows, claims, remote, sent, deps, messages,
    local: () => launchWorker(root, ["execute", "alpha", "2"], crews, deps),
    launch: (...extra: string[]) => launchWorker(root, ["execute", "alpha", "2", "--cloud", ...extra], crews, deps),
    fill: () => valueOf(crews.store.change(all => ({ ok: true, value: { ...all, runs: all.runs.map(r => ({ ...r, cloudWorkers: 1 })) } }))),
    async tick(from = root) {
      await lookHere(from, runner);
      await sendHere(crews, runner);
      return tickCrew(from, ["--spec", "alpha"], crews, deps);
    },
    [Symbol.dispose]() { home[Symbol.dispose](); process.env.SPEC_HUB = saved; repo.cleanup(); } };
}

export function captureCodex({ deps }: ReturnType<typeof cloudLane>) {
  const bound = deps.env.CODEX_HOME;
  const thread = "0194b080-915a-7d57-a528-98717d2de633", calls: string[] = [];
  const wrong = (): never => { calls.push("claude"); throw Error("unrequested Claude operation"); };
  deps.hosts["claude-cloud"] = { ...forbiddenCloud, start: wrong, usage: { label: "Claude", read: wrong, refresh: wrong, line: wrong } };
  deps.hosts["codex-cloud"] = codexCloudHost((args, _text, _cwd, home) => {
    calls.push(home === bound ? args.join(" ") : "wrong profile");
    const events = JSON.stringify({ type: "thread.started", thread_id: thread }) + '\n{"type":"turn.started"}\n';
    return { stdout: new Blob([events]).stream(), stderr: new Blob([]).stream(),
      exited: Promise.resolve(0), interrupt() {}, disconnect() {} };
  });
  return { thread, calls };
}

export async function movedPhase(cancel: boolean) {
  using it = cloudLane();
  const { crews, deps, shared } = it, { calls, thread } = captureCodex(it);
  const home = it.repo.root, folder = existingLane(it);
  valueOf(crews.store.change(all => ({ ok: true, value: { ...all, workers: [
    { id: "here", project: crews.project, run: "crew", host: "claude", kind: "execute", spec: "alpha", target: "2",
      title: "alpha execute 2", cwd: realpathSync(folder.dir), branch: lane, madeAt: 1, leftAt: 2, state: "ended", closing: { ownCommits: 1 },
      moveToCloud: { destination: { host: "codex", home }, notes: ["remember"] } },
  ] } })));
  deps.env = { ...deps.env, CODEX_HOME: shared.dir };
  let cancelled: string | undefined;
  const original = deps.place!;
  if (cancel) deps.place = async (...args) => {
    deps.place = original;
    cancelled = await it.local();
    return original(...args);
  };
  const said = await it.tick(shared.dir);
  if (cancel) {
    expect(cancelled, said).toContain("cancelled");
    expect(calls).toEqual([]);
    await it.tick(shared.dir);
    expect([it.claims(), it.repo.git("--git-dir", it.repo.origin, "for-each-ref", "refs/heads/cloud")]).toEqual([[], ""]);
  } else {
    expect(calls, said).toEqual(["codex exec --cloud --json -"]);
    expect(it.rows()).toMatchObject([{ state: "started", cloud: { session: thread, profile: { home, source: "here" } } }]);
    expect(await it.local()).toContain("Bringing");
    expect(calls).toHaveLength(1);
  }
}
