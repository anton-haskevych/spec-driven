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
import type { AsyncRunner, Runner } from "../core/run";
import { controllerToken, newRunFile } from "../crew/run-state";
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
const SITTER_JOB = parseBackgrounded(BACKGROUND)?.id ?? "";

// One origin whose specs are shipped on request by a crew, with a GitHub that remembers its PRs.
export function releaseCrews(repo: TestRepo, git: Runner) {
  const claudeHome = join(repo.root, "claude");
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  withSettings(repo);
  repo.commitAll("settings");
  repo.git("push", "-q", "origin", "main");
  return { crewOn: (spec: string, lanes: Lanes) => crewOn({ repo, git, claudeHome }, spec, lanes) };
}

interface Origin {
  repo: TestRepo;
  git: Runner;
  claudeHome: string;
}

async function crewOn({ repo, git, claudeHome }: Origin, spec: string, lanes: Lanes) {
  const work = await releaseSpec(repo, git, spec, lanes);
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
    const runText = () => readFileSync(file, "utf8");
    const controller = () => ["--controller", controllerToken(runText())];
    const control = () => ["--spec", spec, ...controller()];
    const tick = (...args: string[]) => crewTick(root, [...control(), ...args], deps, { launch: async ({ target }) => {
      launched.push(target);
      return { text: `Launched: ${spec} execute ${target}`, launched: { id: `n${launched.length}`, title: `${spec} execute ${target}`, at: "t" } };
    } });
    return {
      root, runText, deps, control, tick,
      run: () => tree.write(`.git/spec-board/crew/run-${spec}.md`, newRunFile({ spec, overseer: session, runner: "spec-tests", started: "then", caps: { workers: 2, babysitters: 1 } })),
      start: () => crewStart(root, ["--spec", spec], deps),
      release: (...args: string[]) => crewRelease(root, [...control(), ...args], deps),
      launchSitter: (...args: string[]) => crewLaunch(root, ["babysit", spec, "default", ...args, ...controller()], deps),
      // The sitter's session as the machine lists it.
      sitterIs: (state: Agent["state"]) => { deps.agents = () => ({ ok: true, value: [{ id: SITTER_JOB, sessionId: `${SITTER_JOB}-0`, cwd: realpathSync(work.shared().dir), kind: "background", state, name: `${spec} babysit default` }] }); },
      paused: (action: "pause" | "resume") => setPaused(root, action, control(), deps),
      continue: () => continueCrew(root, control(), deps),
      wait: () => crewWait(root, [...controller(), "--timeout", "2m"], { env: deps.env, runner, asyncRunner, clock: fakeClock() }),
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
    fix: (tree: WorkingCopy, path: string) => work.holding(tree, SITTER, () => { work.commit(tree, path); return pushCommand(tree.dir, [], { ...work.deps, runner: github.runner }); }),
  };
}
export type Crew = Awaited<ReturnType<typeof crewOn>>;
export const inWork = (work: ReleaseSpec, group: string, phase: string, act: () => Promise<string>) => work.holding(work.lane(group), phase, act);
export const sealedPhases = (crew: Crew) => crew.release()?.sealed?.phases.map(({ id }) => id);
