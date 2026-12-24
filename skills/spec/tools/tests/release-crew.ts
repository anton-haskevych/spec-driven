import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { directWork } from "../commands/crew/direct-crew";
import { launchWorker } from "../commands/crew/launch-worker";
import { continueShipping, releaseFinished } from "../commands/crew/ship-crew";
import { changeCrew, startOrTakeOver } from "../commands/crew/start-crew";
import { crewBoards, crewPass, tickCrew } from "../commands/crew/tick-crew";
import { renderTick } from "../commands/crew/tick-result";
import { waitForCrew } from "../commands/crew/wait-crew";
import { projectCrews, type ProjectCrews } from "../crew/project-crews";
import { occupies, type CrewRun, type Crews, type Worker } from "../crew/rules/crews";
import { openHub } from "../hub/open";
import { prMerge } from "../commands/pr/merge";
import { prOpen } from "../commands/pr/open";
import { pushCommand } from "../commands/push";
import type { AsyncRunner, Runner } from "../core/run";
import { crewRequest } from "../runtime/codex/crew-request";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { withCaller, type CallerContext } from "../runtime/caller-context";
import { LOCAL_CODEX } from "../runtime/sessions";
import { phaseCommand } from "../commands/phase";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { prDocPath, specDocPath } from "../plan/kinds";
import type { Agent } from "./crew-fake-deps";
import { crewDepsOn, type CrewDepsOverrides } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { valueOf } from "./hub-fixture";
import { fakeGithub } from "./fake-github";
import { liveSession } from "./factories";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { releaseSpec, SESSION, type Lanes, type ReleaseSpec } from "./release-repo";
import { sendHere, sendsHere } from "./send-here";
import { withSettings } from "./tree";

export const SITTER = prClaimId("default");
const PACKAGE = "sha256:" + "a".repeat(64);
const PLUGIN = "/plugin";

// The words a Codex session's command has after the shared entry let it through for that request.
export function codexRoute(request: string, ...command: string[]): string[] {
  return crewRequest(ordinaryRequest(["spec", request, PACKAGE, "--", ...command], PLUGIN)).args;
}

export const CODEX = { env: { CODEX_THREAD_ID: SESSION }, sessions: [liveSession({ sessionId: `codex-${SESSION}`, status: "busy" })] };
const codexHost: CallerContext = {
  own: { source: LOCAL_CODEX, id: SESSION }, sessions: CODEX.sessions, revision: PACKAGE,
  crew: true, refresh: async () => {},
};

// A crew of this clone that runs, in place of the one it had.
export function crewAtWork(crews: ProjectCrews, spec: string, overseer: string): void {
  const { project, commonDir } = crews;
  const run: CrewRun = { id: crypto.randomUUID(), project, commonDir, spec, overseer, runner: "spec-tests", state: "running", workers: 2, babysitters: 1, startedAt: 0 };
  const before = (all: Crews) => all.runs.map((each) => each.spec === spec && each.commonDir === commonDir ? { ...each, state: "finished" as const, finishedAt: 1 } : each);
  valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [...before(all), run] } })));
}

// One origin whose specs are shipped on request by a crew, with a GitHub that remembers its PRs.
export function releaseCrews(repo: TestRepo, git: Runner) {
  const claudeHome = join(repo.root, "claude");
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  const clock = fakeClock();
  withSettings(repo);
  repo.commitAll("settings");
  repo.git("push", "-q", "origin", "main");
  return { crewOn: (spec: string, lanes: Lanes, cut?: Cut) => crewOn({ repo, git, claudeHome, clock }, spec, lanes, cut) };
}

type Cut = Parameters<typeof releaseSpec>[4];

interface Origin {
  repo: TestRepo;
  git: Runner;
  claudeHome: string;
  // One for all its crews: a session's stamps never go back.
  clock: ReturnType<typeof fakeClock>;
}

async function crewOn({ repo, git, claudeHome, clock }: Origin, spec: string, lanes: Lanes, cut: Cut = {}) {
  const work = await releaseSpec(repo, git, spec, lanes, cut);
  await work.write([["default", work.branch], ...Object.keys(lanes).map((group) => [group, `feat/${spec}-pr-${group.toLowerCase()}`])]
    .map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath(spec, group), doc: { group, branch, state: "not-opened" } })));
  const github = fakeGithub(repo, git);
  // The phases a worker was started for, and what the computer says about every session it started.
  const launched: string[] = [];
  // Whoever works on a phase is done with it.
  const handOffs: ((phase: string) => void)[] = [];
  const sessions: Agent[] = [];
  const now = () => new Date(work.deps.now().getTime() + clock.now());
  // Processes of this machine the crew asks about. Nothing real is started or read.
  const runner: Runner = { run: (argv, options) => {
    if (argv[0] === "ps") return { code: 0, stdout: `${process.pid} ${process.pid} 1 Mon Oct 12 21:00:00 2026 bun\n`, stderr: "" };
    if (argv[0] === "claude" && argv[1] === "--bg") {
      const id = `dead${String(sessions.length + 1).padStart(4, "0")}`, name = argv[argv.indexOf("-n") + 1] ?? "";
      sessions.push({ id, sessionId: `${id}-0`, name, cwd: options?.cwd ?? "", kind: "background", state: "working" });
      return { code: 0, stdout: `backgrounded · ${id} · ${name}\n`, stderr: "" };
    }
    if (argv[0] === "claude") return { code: 0, stdout: "", stderr: "" };
    return github.runner.run(argv, options);
  } };
  const asyncRunner: AsyncRunner = { run: async (argv, options) => runner.run(argv, options) };
  const place: CrewDepsOverrides["place"] = async (_, phase) => {
    if (phase.startsWith("pr-")) return { ok: true, value: { kind: "found", path: realpathSync(sitterTree().dir), branch: work.branch } };
    const group = work.phase(phase).pr ?? "";
    launched.push(phase);
    return { ok: true, value: { kind: "found", path: realpathSync(work.lane(group).dir), branch: `feat/${spec}-pr-${group.toLowerCase()}` } };
  };
  // As the process does that a crew's own commands start. It is a minute later, so a remote that was silent is asked again.
  const sendWhatWaits = () => sendHere({ commonDir: join(realpathSync(repo.dir), ".git") }, github.runner, () => Date.now() + 61_000);
  const at = (tree: WorkingCopy, session = SESSION, overrides: CrewDepsOverrides = {}) => {
    const root = realpathSync(tree.dir);
    const deps = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: session }, now, claudeHome, asyncRunner, sessions: [liveSession({ sessionId: session, cwd: root, status: "busy" })],
      agents: () => ({ ok: true, value: sessions }), place, ...overrides });
    const codex = "CODEX_THREAD_ID" in deps.env;
    const overseer = codex ? `codex-${session}` : session;
    const crews = valueOf(projectCrews(valueOf(openHub()), root, runner, () => now().getTime()));
    const change = crews.store.change;
    // As the overseer types it. In Codex the shared entry lets it through, and it runs inside that session.
    const crew = async (args: string[], run: (args: string[]) => Promise<string>) => {
      const line = await (codex ? withCaller(codexHost, () => run(codexRoute(`oversee ${spec}`, "crew", ...args).slice(2))) : run(args.slice(1)));
      await sendWhatWaits();
      return line;
    };
    const own = ["--spec", spec];
    const ends = (is: (worker: Worker) => boolean) => valueOf(change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => occupies(worker) && is(worker) ? { ...worker, state: "released" as const, slot: undefined } : worker) } })));
    handOffs.push((phase) => ends((worker) => worker.spec === spec && worker.kind === "execute" && worker.target === phase));
    return {
      root, deps, crews,
      tick: (...args: string[]) => crew(["tick", ...own, ...args], (routed) => tickCrew(root, routed, crews, deps)),
      // As the coordinator ticks for this crew.
      pass: async () => renderTick(await crewPass({ root, crews, deps, run: crews.store.read().runs.find((run) => run.spec === spec && run.commonDir === crews.commonDir)!.id, by: overseer, background: true, noLaunch: false, boards: crewBoards(root, deps) })),
      // A crew at work with nobody out, whatever it was before.
      run: () => {
        ends((worker) => worker.spec === spec);
        crewAtWork(crews, spec, overseer);
      },
      start: () => crew(["start", ...own], (args) => startOrTakeOver(root, args, crews, deps)),
      release: (...args: string[]) => crew(["release", ...own, ...args], (routed) => releaseFinished(root, routed, crews, deps)),
      launchSitter: (...args: string[]) => crew(["launch", "babysit", spec, "default", ...args], (routed) => launchWorker(root, routed, crews, deps)),
      // The sitter's session as the machine lists it, a while after its start.
      sitterIs: (state: Agent["state"]) => { clock.sleep(600_000); for (const each of sessions) if (each.name === `${spec} babysit default`) each.state = state; },
      paused: (action: "pause" | "resume") => crew([action, ...own], async (args) => changeCrew(action, args, crews, deps)),
      continue: () => crew(["continue", ...own], (args) => continueShipping(root, args, crews, deps)),
      wait: () => crew(["wait", ...own, "--timeout", "2m"], (args) => waitForCrew(root, args, crews, { ...deps, clock })),
      // A plan correction by the overseer.
      direct: (...command: string[]) => crew(["direct", ...own, ...command], (args) => directWork(root, args, crews, deps, async (each) => phaseCommand(root, each.slice(1), deps))),
    };
  };
  const doc = <T>(path: string): T => {
    repo.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/test-record");
    return JSON.parse(repo.git("show", `refs/test-record:${path}`)) as T;
  };
  const tip = (branch = work.branch) => repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";
  const sitterTree = () => {
    const tree = work.shared();
    tree.git("fetch", "-q", "origin");
    tree.git("reset", "-q", "--hard", `origin/${work.branch}`);
    return tree;
  };
  return {
    work, github, launched, at, tip, sitterTree,
    // The phases a PR's text names.
    named: (pull: number) => [...(github.pulls[pull]?.body ?? "").matchAll(/^- (\w+)\./gm)].map((match) => match[1]),
    anotherMachine: () => repo.clone(`${spec}-second`),
    // The folder of whoever works on a branch that came later.
    treeOn: (branch: string) => {
      repo.git("fetch", "-q", "origin");
      const tree = repo.addWorktree(branch.replaceAll("/", "-"), branch);
      tree.git("reset", "-q", "--hard", `origin/${branch}`);
      return tree;
    },
    release: () => doc<SpecDoc>(specDocPath(spec)).release,
    spec: () => doc<SpecDoc>(specDocPath(spec)),
    pr: (group = "default") => doc<PrDoc>(prDocPath(spec, group)),
    // As an older plugin acts, which doesn't know the request.
    withoutHold: async (act: () => Promise<unknown>) => {
      const { release } = doc<SpecDoc>(specDocPath(spec));
      await work.write([{ op: "update", path: specDocPath(spec), patch: { release: null } }]);
      await act();
      await work.write([{ op: "update", path: specDocPath(spec), patch: { release } }]);
    },
    finish: async (group: string, task: string) => { await work.build(group, task); const phase = task.split(".")[0] ?? ""; await work.mergeBack(group, phase); for (const handOff of handOffs) handOff(phase); },
    merge: (tree: WorkingCopy) => work.holding(tree, SITTER, () => prMerge(tree.dir, [spec, "default", "--method", "squash"], { ...work.deps, runner: github.runner })),
    open: (tree: WorkingCopy) => work.holding(tree, SITTER, () => prOpen(tree.dir, [spec, "default"], { ...work.deps, runner: github.runner, clock: fakeClock() })),
    fix: (tree: WorkingCopy, path: string, board: Runner = github.runner) => work.holding(tree, SITTER, () => { work.commit(tree, path); return pushCommand(tree.dir, [], { ...work.deps, runner: board, seams: sendsHere(board) }); }),
    // Origin takes branches and not the board.
    boardAway: { run: (argv, options) => argv.includes("push") && argv.some((arg) => arg.includes("refs/spec-board/record")) ? { code: 128, stdout: "", stderr: "fatal: unable to access origin" } : github.runner.run(argv, options) } satisfies Runner,
    sendWhatWaits,
  };
}
export type Crew = Awaited<ReturnType<typeof crewOn>>;
export const inWork = (work: ReleaseSpec, group: string, phase: string, act: () => Promise<string>) => work.holding(work.lane(group), phase, act);
export const sealedPhases = (crew: Crew) => crew.release()?.sealed?.phases.map(({ id }) => id);
