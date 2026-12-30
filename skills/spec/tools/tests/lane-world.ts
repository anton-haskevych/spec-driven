import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { PhaseActivity } from "../board/activity";
import { planSourceOf } from "../plan/read-plans";
import { snapshotOf, type ClaudeJob, type ClaudeProcess } from "../runtime/claude/snapshot";
import { boardInputs, NOW, specFixture, workspaceView } from "./board-factories";
import { claudeIn, fastCrewDeps, forbiddenCloud, forbiddenCodexCloud, noCodex } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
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

// One lane with phases 1 and 2, and a Claude that starts what it is told to. A worker that was sent runs until die() is
// called, and the lane's Git answers are set by hand. With `work` phase 1 is no code: it has the folder and phase 2 waits.
export function laneWorld({ spec, needs = [], work = "code" }: { spec?: string; needs?: string[]; work?: "code" | "setup" | "check" } = { spec: "alpha" }) {
  const tree = createTree("restart-");
  const root = realpathSync(tree.root);
  const lane = join(root, "lane");
  mkdirSync(join(lane, ".git"), { recursive: true });
  const isOwn = work !== "code", branch = isOwn ? "work/alpha/1" : BRANCH;
  const kindOf = (id: string) => isOwn && id === "1" ? { work, code: false } : { pr: "A" };
  // `left`: the branch of phase 1 is still here. Cleanup takes it once everything arrived.
  // `extra`: what its commits changed beside the documents.
  const git = { left: false, extra: [] as string[], head: START, status: "", code: 0, own: 0, merged: false, offline: false };
  const state = { done: [] as string[], tasks: { "1": 0 } as Record<string, number>, remade: false, lost: false, released: false, note: "", saw: (task: number) => `2026-12-29 looked at ${task}` };
  let clock = NOW.getTime();
  let sent = 0;
  const removed: string[] = [];
  const woken: string[] = [];
  const jobs = new Map<string, ClaudeJob>();
  const processes: ClaudeProcess[] = [{ sessionId: OWN, state: "live" }];
  // The crew of the whole board leaves specs with a spec branch alone.
  const specBranch = spec ? { cutFrom: START, shipAlone: [] } : undefined;
  const board = () => {
    const phases = ["1", "2"].map(id => phaseState({ id, done: state.done.includes(id), ...(isOwn && id === "1" && { work, code: false }), edges: phaseEdges({ declared: true, ...(!isOwn || id === "2") && { pr: "A" }, needs: id === "2" ? needs : [], needsMerged: id === "1" && state.released ? ["2"] : [] }), ...(id === "2" && state.released && { merged: true }) }));
    const fixture = specFixture("alpha", { phases });
    if (specBranch) fixture.node.specBranch = specBranch;
    const docs = joinedDocs("alpha", ["1", "2"].map(id => phaseDoc({ id, ...kindOf(id), needs: id === "2" ? needs : [], ...(id === "1" && state.note && { handoff: { at: "2026-12-29T10:00:00Z", by: "dead0001", note: state.note } }), ...(id === "1" && state.released && { needsMerged: ["2"] }), ...(id === "2" && state.released && { merges: [{ number: 7, head: FIX, mergedSha: START, tasks: ["2.1", "2.2"] }] }),
      tasks: [1, 2].map(n => task({ id: id + "." + n, ...((state.done.includes(id) || n <= (state.tasks[id] ?? 0)) && { done: true, evidence: isOwn && id === "1" ? state.saw(n) : FIX + " on origin/" + BRANCH }) })) })), specBranch && { specBranch });
    const partial = Object.keys(state.tasks).filter(id => state.tasks[id] && !state.done.includes(id));
    return boardInputs([fixture], { sessions: { ok: true, value: [] }, workspaces: existsSync(lane) ? [workspaceView(lane, [], { branch })] : [],
      plans: planSourceOf({ kind: "read", live: true, view: viewOf(docs) }),
      joinedActivity: new Map<string, PhaseActivity>([...partial.filter(id => !isOwn || id !== "1").map(id => ["alpha#" + id, { wipIn: [lane], tickedIn: [] }] as [string, PhaseActivity]),
        ...state.done.filter(id => !isOwn || id !== "1").map(id => ["alpha#" + id, { wipIn: [], tickedIn: [lane], built: { prGroup: "A", prNotOpened: false } }] as [string, PhaseActivity])]) });
  };
  const deps = fastCrewDeps(root, { env, now: () => new Date(clock), observeBoard: async () => ({ ok: true, value: board() }),
    hosts: { claude: claudeIn(() => deps, () => snapshotOf({ jobs, processes }, new Date(clock))), codex: noCodex, "claude-cloud": forbiddenCloud, "codex-cloud": forbiddenCodexCloud },
    place: async () => state.remade ? { ok: true, value: { kind: "added", how: "reused-branch", freshness: { kind: "behind", commits: 2, why: "it also has 1 commit of its own", merge: true }, branch, path: lane, setup: { copied: [] } } }
      : { ok: true, value: { kind: "found", branch, path: lane } } });
  const ok = (stdout = "") => ({ stdout, stderr: "", code: 0 });
  const pinned = strictRunner(publishedBranch("feat/alpha", SHARED));
  const { run } = deps.runner;
  deps.runner.run = (argv, options) => {
    const words = argv.join(" ");
    if (argv[1] === "--bg" && state.lost) return { stdout: "", stderr: "timed out after 60000 ms", code: 1 };
    if (argv[1] === "--bg" && argv[2] === "--resume") {
      const id = argv[3]!.split("-")[0]!;
      processes.push({ sessionId: argv[3]!, jobId: id, state: "live", name: jobs.get(id)?.name, cwd: lane });
      woken.push(argv[4]!);
      return ok("backgrounded · " + id + " · alpha execute");
    }
    if (argv[1] === "--bg") {
      const id = "dead000" + ++sent;
      const name = argv[argv.indexOf("-n") + 1] ?? "", cwd = options?.cwd ?? lane;
      jobs.set(id, { sessionId: session(id), settled: false, createdAt: new Date(clock).toISOString(), updatedAt: "2026-10-01T00:00:00Z", name, cwd });
      processes.push({ sessionId: session(id), jobId: id, state: "live", name, cwd });
      deps.runner.calls.push([...argv]);
      return ok("backgrounded · " + id + " · alpha execute");
    }
    if (argv[0] === "claude" && (argv[1] === "stop" || argv[1] === "rm")) {
      removed.push(argv[1] + " " + argv[2]);
      return ok();
    }
    if ((options?.cwd === lane || words.includes(" -C " + lane + " ")) && words.includes("status --porcelain")) return { stdout: git.status, stderr: git.code ? "fatal: bad index" : "", code: git.code };
    if (words === "git rev-parse HEAD") return ok(options?.cwd === lane ? git.head : START);
    if (words.includes("branch --show-current")) return ok(branch);
    if (words.includes("merge-base --is-ancestor")) return { ...ok(), code: git.merged ? 0 : 1 };
    if (words.startsWith("git rev-list --count --first-parent")) return ok(String(git.own));
    if (words.includes("rev-list --first-parent --no-merges")) return ok(git.merged ? "" : FIX);
    if (words.startsWith("git rev-parse --verify --quiet refs/heads/work/")) return git.left && words.includes("/" + branch + "^") ? ok(git.head) : { ...ok(), code: 1 };
    if (isOwn && words === "git symbolic-ref --short refs/remotes/origin/HEAD") return ok("origin/main");
    if (isOwn && words === "git rev-parse --verify --quiet refs/remotes/origin/main^{commit}") return ok(START);
    if (words.startsWith("git log --no-merges --format= --name-only -z")) return ok(git.extra.join("\0"));
    if (words === "git remote get-url origin") return { ...ok(), code: 2 };
    if (git.offline && argv[1] === "ls-remote") return { stdout: "", stderr: "unreachable", code: 128 };
    if (/refs\/(heads|remotes\/origin)\/feat\/alpha(\^|$)/.test(words) || words.endsWith(" " + SHARED)) return pinned.run(argv, options);
    if (words.includes("refs/remotes/origin/" + BRANCH)) return { ...ok(), code: 1 };
    return run(argv, options);
  };
  return {
    tree, root, lane, git, state, deps, board, jobs, processes, removed, woken,
    now: () => clock,
    sent: () => sent,
    brief: (phase = "1") => readFileSync(join(root, ".git/spec-board/crew/briefs/alpha#" + phase + ".md"), "utf8"),
    // Its process is gone and its job file still says working.
    die: () => { processes.length = 1; },
    later: (minutes = 10) => { clock += minutes * 60_000; },
  };
}
