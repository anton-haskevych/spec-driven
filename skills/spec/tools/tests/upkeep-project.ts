import { committedDocs } from "../core/spec-docs";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { boardUpkeep } from "../plan/board-upkeep";
import { withCommits } from "./committed-tree";
import { fakeRecord, seedRecord } from "./fake-record";
import { specFiles } from "./join-fixtures";
import { asyncStubRunner, publishedBranch, stubRunner } from "./stub-runner";

export const now = new Date("2026-11-13T18:00:00Z");
const FIRST = "a".repeat(40);

export function project(names: string[]) {
  const files = new Map<string, string>();
  for (const name of names) {
    const dir = "docs/specs/" + name + "/";
    files.set(dir + "CLAUDE.md", "---\nstatus: " + (name === "closed" ? "done" : "active") + "\n---\n# Spec");
    for (const [path, text] of specFiles([{ id: "1", tasks: ["Ship"], edges: "pr: A" }])) files.set(dir + path, text);
  }
  return { files, docs: committedDocs(FIRST, files) };
}

// Origin's main, which can move. `calls` has every question to Git, also those that the files answer.
export function movingMain(files: Map<string, string>, worktreeCode = 0) {
  const commits = new Map([[FIRST, files]]), calls: string[] = [];
  let tip = FIRST;
  const answer: Runner = { run: (argv, options) => withCommits(stubRunner([
    ...publishedBranch("main", tip),
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: "/scratch/.git" }],
    [["git", "--no-optional-locks", "worktree"], { code: worktreeCode }],
    [["git", "ls-remote", "--heads"], {}],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}],
  ]), commits).runner.run(argv, options) };
  const runner: Runner = { run(argv, options) { calls.push(argv.join(" ")); return answer.run(argv, options); } };
  return { runner, calls, git: gitAt("/scratch", runner), tip: () => tip,
    move(to: string, next: Map<string, string>) { commits.set(to, next); tip = to; } };
}

// For real Git, where nobody else is around.
export const nothingHeard = { holdsTurn: () => true, heardMain: () => undefined, heardClaims: () => ({ ok: true as const, value: [] }) };

export function upkeepProject(names: string[], worktreeCode = 0) {
  const { files } = project(names);
  const main = movingMain(files, worktreeCode), port = fakeRecord();
  // What the hub of this computer knows by now.
  const heard: { main?: string; claims: { spec: string }[] } = { claims: [] };
  const scans = asyncStubRunner([]);
  const asyncRunner: AsyncRunner = { run(argv, options) { main.calls.push(argv.join(" ")); return scans.run(argv, options); } };
  const run = (git = main.git) => boardUpkeep({ git, branch: "main", port, asyncRunner, now: () => now,
    authorized: () => true, holdsTurn: () => true, heardMain: () => heard.main, heardClaims: () => ({ ok: true, value: heard.claims }) });
  return { files, port, run, main, heard };
}

// Somebody else is faster this many times. Each time another document of theirs is there.
export function loseRaces(port: ReturnType<typeof fakeRecord>, times: number, meanwhile: () => void = () => {}) {
  port.racerBeforeNextPush = () => {
    seedRecord(port, { [`tags/race-${times}.json`]: { id: `race-${times}` } });
    meanwhile();
    if (times > 1) loseRaces(port, times - 1);
  };
}
