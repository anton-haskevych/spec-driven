import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { PhaseActivity } from "../board/activity";
import { selectionWorld } from "../commands/crew/tick-ports";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { readReleased } from "../crew/launch-released";
import { newRunFile } from "../crew/run-state";
import { planSourceOf } from "../plan/read-plans";
import { snapshotOf, type ClaudeJob, type ClaudeProcess } from "../runtime/claude/snapshot";
import { boardInputs, NOW, specFixture, workspaceView } from "./board-factories";
import { claudeIn, fastCrewDeps, noCodex } from "./crew-fake-deps";
import { env, OWN, tickPorts } from "./crew-tick-fast";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { publishedBranch, strictRunner } from "./stub-runner";
import { createTree } from "./tree";

const START = "a".repeat(40);
export const FIX = "c".repeat(40);
const SHARED = "d".repeat(40);
const BRANCH = "feat/alpha-pr-a";
const session = (id: string) => id + "-1234-4567-8912-123456789abc";

// One lane with phases 1 and 2. Ticks and launches are the real ones up to `claude --bg`. A worker that was sent runs
// until die() is called, and the lane's Git answers are set by hand.
export function restartCrew({ spec, needs = [] }: { spec?: string; needs?: string[] } = { spec: "alpha" }) {
  const tree = createTree("restart-");
  const root = realpathSync(tree.root);
  const lane = join(root, "lane");
  mkdirSync(join(lane, ".git"), { recursive: true });
  const git = { head: START, status: "", code: 0, own: 0, merged: false, offline: false };
  const state = { done: [] as string[], tasks: { "1": 0 } as Record<string, number>, remade: false };
  let clock = NOW.getTime();
  let sent = 0;
  const jobs = new Map<string, ClaudeJob>();
  const processes: ClaudeProcess[] = [{ sessionId: OWN, state: "live" }];
  // The crew of the whole board leaves specs with a spec branch alone.
  const specBranch = spec ? { cutFrom: START, shipAlone: [] } : undefined;
  const board = () => {
    const phases = ["1", "2"].map(id => phaseState({ id, done: state.done.includes(id), edges: phaseEdges({ declared: true, pr: "A", needs: id === "2" ? needs : [] }) }));
    const fixture = specFixture("alpha", { phases });
    if (specBranch) fixture.node.specBranch = specBranch;
    const docs = joinedDocs("alpha", ["1", "2"].map(id => phaseDoc({ id, pr: "A",
      tasks: [1, 2].map(n => task({ id: id + "." + n, ...((state.done.includes(id) || n <= (state.tasks[id] ?? 0)) && { done: true, evidence: FIX + " on origin/" + BRANCH }) })) })), specBranch && { specBranch });
    const partial = Object.keys(state.tasks).filter(id => state.tasks[id] && !state.done.includes(id));
    return boardInputs([fixture], { sessions: { ok: true, value: [] }, workspaces: existsSync(lane) ? [workspaceView(lane, [], { branch: BRANCH })] : [],
      plans: planSourceOf({ kind: "read", live: true, view: viewOf(docs) }),
      joinedActivity: new Map<string, PhaseActivity>([...partial.map(id => ["alpha#" + id, { wipIn: [lane], tickedIn: [] }] as [string, PhaseActivity]),
        ...state.done.map(id => ["alpha#" + id, { wipIn: [], tickedIn: [lane], built: { prGroup: "A", prNotOpened: false } }] as [string, PhaseActivity])]) });
  };
  const deps = fastCrewDeps(root, { env, now: () => new Date(clock), observeBoard: async () => ({ ok: true, value: board() }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    hosts: { claude: claudeIn(() => deps, () => snapshotOf({ jobs, processes }, new Date(clock))), codex: noCodex },
    place: async () => state.remade ? { ok: true, value: { kind: "added", how: "reused-branch", freshness: { kind: "behind", commits: 2, why: "it also has 1 commit of its own", merge: true }, branch: BRANCH, path: lane, setup: { copied: [] } } }
      : { ok: true, value: { kind: "found", branch: BRANCH, path: lane } } });
  const ok = (stdout = "") => ({ stdout, stderr: "", code: 0 });
  const pinned = strictRunner(publishedBranch("feat/alpha", SHARED));
  const { run } = deps.runner;
  deps.runner.run = (argv, options) => {
    const words = argv.join(" ");
    if (argv[1] === "--bg") {
      const id = "dead000" + ++sent;
      jobs.set(id, { sessionId: session(id), settled: false, updatedAt: "2026-10-01T00:00:00Z" });
      processes.push({ sessionId: session(id), jobId: id, state: "live" });
      deps.runner.calls.push([...argv]);
      return ok("backgrounded · " + id + " · alpha execute");
    }
    if (options?.cwd === lane && words.includes("status --porcelain")) return { stdout: git.status, stderr: git.code ? "fatal: bad index" : "", code: git.code };
    if (words === "git rev-parse HEAD") return ok(options?.cwd === lane ? git.head : START);
    if (words.includes("branch --show-current")) return ok(BRANCH);
    if (words.includes("merge-base --is-ancestor")) return { ...ok(), code: git.merged ? 0 : 1 };
    if (words.startsWith("git rev-list --count --first-parent")) return ok(String(git.own));
    if (words.includes("rev-list --first-parent --no-merges")) return ok(git.merged ? "" : FIX);
    if (words === "git remote get-url origin") return { ...ok(), code: 2 };
    if (git.offline && argv[1] === "ls-remote") return { stdout: "", stderr: "unreachable", code: 128 };
    if (/refs\/(heads|remotes\/origin)\/feat\/alpha(\^|$)/.test(words) || words.endsWith(" " + SHARED)) return pinned.run(argv, options);
    if (words.includes("refs/remotes/origin/" + BRANCH)) return { ...ok(), code: 1 };
    return run(argv, options);
  };
  tree.write(".git/spec-board/crew/run" + (spec ? "-" + spec : "") + ".md",
    newRunFile({ ...(spec && { spec }), runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  const words: Record<string, string> = {};
  const tick = (...flags: string[]) => {
    clock += 10 * 60_000;
    const { launch, ...ports } = tickPorts(selectionWorld(board(), NOW), []).fake;
    return crewTick(root, [...spec ? ["--spec", spec] : [], ...flags], deps, { ...ports, lastWords: async ({ id }) => words[id] });
  };
  return {
    lane, common: join(root, ".git"), git, state, words, tick, deps,
    sent: () => sent,
    brief: (phase = "1") => readFileSync(join(root, ".git/spec-board/crew/briefs/alpha#" + phase + ".md"), "utf8"),
    facts: () => readReleased(join(root, ".git")).flatMap(({ fact }) => fact ?? []),
    // Its process is gone and its job file still says working.
    die: () => { processes.length = 1; },
    later: () => { clock += 10 * 60_000; },
    launch: (phase: string, ...notes: string[]) => crewLaunch(root, ["execute", "alpha", phase, ...notes.flatMap(note => ["--note", note])], deps),
    cleanup: () => tree.cleanup(),
  };
}
