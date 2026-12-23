import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { continueCrew } from "../commands/crew/continue";
import { crewLaunch } from "../commands/crew/launch";
import { crewStart } from "../commands/crew/overseer";
import { setPaused } from "../commands/crew/pause";
import { crewRelease } from "../commands/crew/release";
import { crewTick } from "../commands/crew/tick";
import { crewWait } from "../commands/crew/wait";
import { prMerge } from "../commands/pr/merge";
import { prOpen } from "../commands/pr/open";
import { pushCommand } from "../commands/push";
import { recordCommand, systemRecordDeps } from "../commands/record";
import type { AsyncRunner, Runner } from "../core/run";
import { controllerToken, newRunFile } from "../crew/run-state";
import { crewRequest } from "../runtime/codex/crew-request";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { withSessionHost, type CrewHost } from "../runtime/crew-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { directCrew } from "../commands/crew/direct";
import { phaseCommand } from "../commands/phase";
import { parseBackgrounded } from "../launch/background";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { prDocPath, specDocPath } from "../plan/kinds";
import type { Agent } from "../sessions/agents";
import { crewDepsOn, type CrewDepsOverrides } from "./crew-fake-deps";
import { fakeClock } from "./fake-clock";
import { fakeGithub } from "./fake-github";
import { liveSession } from "./factories";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { releaseSpec, SESSION, type Lanes, type ReleaseSpec } from "./release-repo";
import { withSettings } from "./tree";

export const SITTER = prClaimId("default");
const BACKGROUND = readFileSync(join(import.meta.dir, "fixtures", "claude-bg-stdout.txt"), "utf8");
const PACKAGE = "sha256:" + "a".repeat(64);
const PLUGIN = "/plugin";

// The words a Codex session's command has after the shared entry let it through for that request.
export function codexRoute(request: string, ...command: string[]): string[] {
  return crewRequest(ordinaryRequest(["spec", request, PACKAGE, "--", ...command], PLUGIN)).args;
}

export const CODEX = { env: { CODEX_THREAD_ID: SESSION }, sessions: [liveSession({ sessionId: `codex-${SESSION}`, status: "busy" })] };
const codexHost: CrewHost = {
  own: { source: LOCAL_CODEX, id: SESSION }, sessions: CODEX.sessions, revision: PACKAGE,
  agents: () => ({ ok: true, value: [] }), refresh: async () => {}, lastTurn: () => undefined, confirm: async () => false,
  launch: async () => { throw new Error("no Codex session is started here"); },
};
const SITTER_JOB = parseBackgrounded(BACKGROUND)?.id ?? "";

// One origin whose specs are shipped on request by a crew, with a GitHub that remembers its PRs.
export function releaseCrews(repo: TestRepo, git: Runner) {
  const claudeHome = join(repo.root, "claude");
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  withSettings(repo);
  repo.commitAll("settings");
  repo.git("push", "-q", "origin", "main");
  return { crewOn: (spec: string, lanes: Lanes, cut?: Cut) => crewOn({ repo, git, claudeHome }, spec, lanes, cut) };
}

type Cut = Parameters<typeof releaseSpec>[4];

interface Origin {
  repo: TestRepo;
  git: Runner;
  claudeHome: string;
}

async function crewOn({ repo, git, claudeHome }: Origin, spec: string, lanes: Lanes, cut: Cut = {}) {
  const work = await releaseSpec(repo, git, spec, lanes, cut);
  await work.write([["default", work.branch], ...Object.keys(lanes).map((group) => [group, `feat/${spec}-pr-${group.toLowerCase()}`])]
    .map(([group = "", branch = ""]) => ({ op: "create", path: prDocPath(spec, group), doc: { group, branch, state: "not-opened" } })));
  const github = fakeGithub(repo, git);
  const launched: string[] = [];
  // Processes of this machine the crew asks about. Nothing real is started or read.
  const runner: Runner = { run: (argv, options) => {
    if (argv[0] === "ps") return { code: 0, stdout: "", stderr: "" };
    if (argv[0] === "claude") return { code: 0, stdout: argv[1] === "--bg" ? BACKGROUND : "", stderr: "" };
    return github.runner.run(argv, options);
  } };
  const asyncRunner: AsyncRunner = { run: async (argv, options) => runner.run(argv, options) };
  const at = (tree: WorkingCopy, session = SESSION, overrides: CrewDepsOverrides = {}) => {
    const root = realpathSync(tree.dir);
    const file = join(root, `.git/spec-board/crew/run-${spec}.md`);
    const deps = crewDepsOn(runner, { env: { CLAUDE_CODE_SESSION_ID: session }, now: work.deps.now, claudeHome, asyncRunner, sessions: [liveSession({ sessionId: session, cwd: root, status: "busy" })],
      place: async () => ({ ok: true, value: { kind: "found", path: realpathSync(sitterTree().dir), branch: work.branch } }), ...overrides });
    const codex = "CODEX_THREAD_ID" in deps.env;
    const runText = () => readFileSync(file, "utf8");
    const controller = () => ["--controller", controllerToken(runText())];
    const control = () => ["--spec", spec, ...controller()];
    // As the overseer types it. In Codex the shared entry lets it through, and it runs inside that session.
    const crew = (args: string[], run: (args: string[]) => Promise<string>) =>
      codex ? withSessionHost(codexHost, () => run(codexRoute(`oversee ${spec}`, "crew", ...args).slice(2))) : run(args.slice(1));
    const tick = (...args: string[]) => crew(["tick", ...control(), ...args], (routed) => crewTick(root, routed, deps, { launch: async ({ target }) => {
      launched.push(target);
      return { text: `Launched: ${spec} execute ${target}`, launched: { id: `n${launched.length}`, title: `${spec} execute ${target}`, at: "t" } };
    } }));
    return {
      root, runText, deps, tick,
      run: () => tree.write(`.git/spec-board/crew/run-${spec}.md`, newRunFile({ spec, overseer: codex ? `codex-${session}` : session, runner: "spec-tests", started: "then", caps: { workers: 2, babysitters: 1 } })),
      start: () => crew(["start", "--spec", spec], (args) => crewStart(root, args, deps)),
      release: (...args: string[]) => crew(["release", ...control(), ...args], (routed) => crewRelease(root, routed, deps)),
      launchSitter: (...args: string[]) => crew(["launch", "babysit", spec, "default", ...args, ...controller()], (routed) => crewLaunch(root, routed, deps)),
      // The sitter's session as the machine lists it.
      sitterIs: (state: Agent["state"]) => { deps.agents = () => ({ ok: true, value: [{ id: SITTER_JOB, sessionId: `${SITTER_JOB}-0`, cwd: realpathSync(work.shared().dir), kind: "background", state, name: `${spec} babysit default` }] }); },
      paused: (action: "pause" | "resume") => crew([action, ...control()], (args) => setPaused(root, action, args, deps)),
      continue: () => crew(["continue", ...control()], (args) => continueCrew(root, args, deps)),
      wait: () => crew(["wait", ...controller(), "--timeout", "2m"], (args) => crewWait(root, args, { env: deps.env, runner, asyncRunner, clock: fakeClock() })),
      // A plan correction by the overseer.
      direct: (...command: string[]) => crew(["direct", "--spec", spec, controllerToken(runText()), ...command], (args) => Promise.resolve(directCrew(root, args, deps, async (each) => phaseCommand(root, each.slice(1), deps)))),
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
    finish: async (group: string, task: string) => { await work.build(group, task); await work.mergeBack(group, task.split(".")[0] ?? ""); },
    merge: (tree: WorkingCopy) => work.holding(tree, SITTER, () => prMerge(tree.dir, [spec, "default", "--method", "squash"], { ...work.deps, runner: github.runner })),
    open: (tree: WorkingCopy) => work.holding(tree, SITTER, () => prOpen(tree.dir, [spec, "default"], { ...work.deps, runner: github.runner, clock: fakeClock() })),
    fix: (tree: WorkingCopy, path: string, board: Runner = github.runner) => work.holding(tree, SITTER, () => { work.commit(tree, path); return pushCommand(tree.dir, [], { ...work.deps, runner: board }); }),
    // Origin takes branches and not the board.
    boardAway: { run: (argv, options) => argv.includes("push") && argv.some((arg) => arg.includes("refs/spec-board/record")) ? { code: 128, stdout: "", stderr: "fatal: unable to access origin" } : github.runner.run(argv, options) } satisfies Runner,
    sync: () => recordCommand(repo.dir, ["sync"], { ...systemRecordDeps(), ...work.deps, runner: github.runner }),
  };
}
export type Crew = Awaited<ReturnType<typeof crewOn>>;
export const inWork = (work: ReleaseSpec, group: string, phase: string, act: () => Promise<string>) => work.holding(work.lane(group), phase, act);
export const sealedPhases = (crew: Crew) => crew.release()?.sealed?.phases.map(({ id }) => id);
