import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { RunOptions, RunResult, Runner } from "../core/run";
import type { PhaseState, SpecState } from "../core/spec-state";
import { gatherCloseFacts } from "../close/gather";
import type { OriginSeen } from "../close/origin-seen";
import type { CloseScope, ScopePlan } from "../close/scope";
import { closeVerdict } from "../close/verdict";
import type { PrRow } from "../pr/checks/rollup";
import { specLayout } from "../pr/groups";
import { phaseEdges, phaseState } from "./factories";

type Reply = Partial<RunResult> | undefined;
type Script = (command: string, argv: readonly string[]) => Reply;

interface Call {
  argv: string[];
  options: RunOptions;
  code: number;
}

// Answers from `script`; an unscripted call fails, and call number `failAt` fails whatever the script says.
function scripted(script: Script, failAt?: number): Runner & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    run(argv, options = {}) {
      const reply = calls.length === failAt ? { code: 1, stderr: "fatal: injected" } : script(argv.join(" "), argv);
      const result = reply ? { code: 0, stdout: "", stderr: "", ...reply } : { code: 1, stdout: "", stderr: "fatal: unscripted" };
      calls.push({ argv: [...argv], options, code: result.code });
      return result;
    },
  };
}

const grouped = (id: string, pr: string, extra: Partial<PhaseState> = {}) => phaseState({ id, edges: phaseEdges({ declared: true, pr }), ...extra });
const state = (phases: PhaseState[]): SpecState => ({ spec: { name: "x", dir: "/repo/docs/specs/x" }, hasProgress: true, phases });
const MID_GROUP = specLayout(state([grouped("1", "A", { done: true }), grouped("2", "A")]));

const planOf = (extra: Partial<ScopePlan> = {}): CloseScope["plan"] => ({ ok: true, value: {
  readBoard: () => ({ ok: true, value: undefined }), layout: MID_GROUP, readWork: () => ({ worked: { ok: true, value: [] }, elsewhere: [], doctor: [], isJoined: true }), ...extra } });

function scope(extra: Partial<CloseScope> = {}): CloseScope {
  return { spec: "x", specDir: "docs/specs/x/", also: [], branch: "feat/x-pr-a", defaultBranch: "main", docs: "main", isPlaced: false, plan: planOf(), ...extra };
}

// What the hub last saw of origin. `tips`: of the branches it has.
// `went on`: its PR is merged, and the folder has that merge.
interface Seen { pr?: Partial<PrRow> | "unknown" | "went on"; tips?: Record<string, string>; leaves?: boolean }
const TRACKED = "refs/remotes/origin/feat/x-pr-a";
const origin = ({ pr, tips = { "feat/x-pr-a": TRACKED }, leaves = false }: Seen = {}): OriginSeen => ({
  readAt: Date.now(), leavesByItself: () => leaves, tipsOf: (branch) => tips[branch] === undefined ? [] : [tips[branch]],
  mergedHeadOf: () => pr === "went on" || (typeof pr === "object" && pr.state === "MERGED") ? "h1" : undefined,
  prOf: () => pr === "unknown" ? { ok: false, reason: "it wasn't asked yet" } : { ok: true, value: typeof pr === "object" ? { number: 12, branch: "feat/x-pr-a", state: "OPEN", draft: false, url: "", base: "main", headRefOid: "h1", ...pr } : undefined },
});

// The branch's two commits are on origin under its own name; a squash merge put them on main as one new commit.
const branchRepo: Script = (command, argv) => {
  if (command === COMMON_DIR) return { stdout: "/repo/.git\n" };
  if (command.startsWith("git --no-optional-locks status")) return { stdout: "" };
  if (command.startsWith("git rev-list --count HEAD --not")) return { stdout: argv.includes("refs/remotes/origin/feat/x-pr-a") || argv.includes("h1") ? "0" : "2" };
  if (command === "git rev-parse HEAD" || command.startsWith(PATCHES)) return { stdout: "" };
  if (command.startsWith("git cat-file -e h1")) return {};
  if (command.startsWith("git log --no-merges") && argv.includes("refs/remotes/origin/main")) return { stdout: "" };
  if (command === "git rev-parse --verify --quiet refs/remotes/origin/main^{commit}") return { stdout: "m1\n" };
  if (command === "git merge-base HEAD m1") return { stdout: "b1\n" };
  if (command.startsWith("git log -1 --format=%H")) return { stdout: "" };
  if (command.startsWith("git diff --name-status")) return { stdout: "" };
  return undefined;
};

// What is checked for keys before anything leaves.
const PATCHES = "git -c core.quotePath=false -c log.showRoot=true log";
const COMMON_DIR = "git rev-parse --path-format=absolute --git-common-dir";
const OPEN_PR: Seen = { pr: {} }, MERGED_PR: Seen = { pr: { state: "MERGED" }, tips: {} };

function verdictOf(runner: Runner, seen: Seen = {}, extra: Partial<CloseScope> = {}) {
  const verdict = closeVerdict(gatherCloseFacts({ git: gitAt("/repo", runner), origin: { ok: true, value: origin(seen) } }, scope(extra)));
  return verdict.kind === "safe" ? verdict.where : { kind: verdict.kind, open: verdict.open.map(({ code }) => code) };
}

function checkReadFailures(happy: ReturnType<typeof scripted>, script: Script, seen: Seen, extra: Partial<CloseScope> = {}) {
  for (const [index, call] of happy.calls.entries()) {
    if (call.code !== 0 || call.argv.join(" ").startsWith("git log -1 --format=%H")) continue;
    expect(verdictOf(scripted(script, index), seen, extra).kind, call.argv.join(" ")).toBe("blocked");
  }
}

describe("gatherCloseFacts", () => {
  test("a pushed branch with an open PR is that PR", () => {
    expect(verdictOf(scripted(branchRepo), OPEN_PR)).toEqual({ kind: "pr", branch: "feat/x-pr-a", pr: 12 });
  });

  test("a pushed branch mid-group with no PR is unopened", () => {
    expect(verdictOf(scripted(branchRepo))).toEqual({ kind: "unopened", branch: "feat/x-pr-a", opensAfter: ["2"] });
  });

  test("a setup or check branch is where its work stays, and nobody is asked where it goes", () => {
    const layout = specLayout(state([grouped("1", "A"), phaseState({ id: "9", code: false, work: "check" })])), branch = "work/x/9";
    const pushed = { tips: { [branch]: TRACKED } };
    expect(verdictOf(scripted(branchRepo), pushed, { branch, plan: planOf({ layout }) })).toEqual({ kind: "branch", branch });
    expect(closeVerdict(gatherCloseFacts({ git: gitAt("/repo", scripted(branchRepo)), origin: { ok: true, value: origin(pushed) } }, scope({ branch, plan: planOf({ layout }) }))).open).toEqual([]);
  });

  test("a squash-merged PR whose remote branch is gone is main: its head says the commits landed", () => {
    expect(verdictOf(scripted(branchRepo), MERGED_PR)).toEqual({ kind: "main" });
  });

  test("a branch that went on after its PR asks only for finished code that waits for a PR", () => {
    const went: Seen = { pr: "went on", tips: {} }, done = specLayout(state([grouped("1", "A", { done: true }), grouped("2", "A", { done: true })]));
    const shipped = (...ids: string[]) => ({ plan: planOf({ layout: done, shipped: new Set(ids) }) });
    const withCode: Script = (command, argv) => command.startsWith("git log --no-merges") ? { stdout: "src/new.ts\0" } : branchRepo(command, argv);
    const asked = (script: Script, extra: Partial<CloseScope>) => closeVerdict(gatherCloseFacts({ git: gitAt("/repo", scripted(script)), origin: { ok: true, value: origin(went) } }, scope(extra))).open.map(({ code }) => code);
    const spec = { branch: "feat/x" };
    expect({
      "phases are open": asked(withCode, {}), "new code is finished": asked(withCode, shipped("1")), "everything shipped": asked(branchRepo, shipped("1", "2")),
      "code that no phase names": asked(withCode, shipped("1", "2")), "documents on a branch without a group": asked(branchRepo, spec), "code there": asked(withCode, spec),
    }).toEqual({
      "phases are open": [], "new code is finished": ["pr-not-opened"], "everything shipped": [],
      "code that no phase names": ["pr-not-opened"], "documents on a branch without a group": [], "code there": ["no-pr-group"],
    });
    expect(verdictOf(scripted(branchRepo), went, shipped("1", "2"))).toEqual({ kind: "branch", branch: "feat/x-pr-a" });
  });

  test("a branch origin doesn't have counts every commit", () => {
    expect(verdictOf(scripted(branchRepo), { tips: {} })).toMatchObject({ kind: "blocked", open: ["unpushed"] });
  });

  test("nothing is asked of origin or GitHub", () => {
    const runner = scripted(branchRepo);
    verdictOf(runner, OPEN_PR);
    expect(runner.calls.map(({ argv }) => argv.join(" ")).filter((command) => /^gh |fetch|ls-remote|push/.test(command))).toEqual([]);
  });

  test("commits that leave by themselves keep nobody, and the others do", () => {
    const facts = (leaves: boolean) => gatherCloseFacts({ git: gitAt("/repo", scripted((command, argv) => command === "git rev-parse HEAD" ? { stdout: "h2\n" } : branchRepo(command, argv))), origin: { ok: true, value: origin({ tips: {}, leaves }) } }, scope());
    expect(closeVerdict(facts(true))).toMatchObject({ kind: "safe", isLeaving: true, open: [] });
    expect(closeVerdict(facts(false))).toMatchObject({ kind: "blocked", open: [{ code: "unpushed" }] });
  });

  test("while nobody has seen origin or its PRs yet, nothing is taken for safe", () => {
    const unseen = closeVerdict(gatherCloseFacts({ git: gitAt("/repo", scripted(branchRepo)), origin: { ok: false, reason: "it was not read yet" } }, scope()));
    expect(unseen).toMatchObject({ kind: "blocked", open: [{ code: "offline" }] });
    expect(verdictOf(scripted(branchRepo), { pr: "unknown" })).toMatchObject({ kind: "blocked", open: ["unreadable"] });
  });

  test("a lane merged back reads the spec branch's PR, unopened while lane phases remain", () => {
    const layout = specLayout(state([grouped("1", "A", { done: true }), grouped("2", "B")]), { cutFrom: "c0", shipAlone: [] });
    const script: Script = (command) => {
      if (command === COMMON_DIR) return { stdout: "/repo/.git\n" };
      if (command.startsWith("git --no-optional-locks status")) return { stdout: "" };
      if (command.startsWith("git rev-list --count HEAD --not refs/remotes/origin/main")) return { stdout: "0" };
      if (command === "git rev-parse --verify --quiet refs/remotes/origin/main^{commit}") return { stdout: "m1\n" };
      if (command === "git merge-base HEAD m1") return { stdout: "b1\n" };
      if (command.startsWith("git log -1 --format=%H")) return { stdout: "" };
      if (command.startsWith("git diff --name-status")) return { stdout: "" };
      if (command === "git rev-parse HEAD") return { stdout: "l1\n" };
      if (command === "git --no-replace-objects rev-list -1 l1 refs/remotes/origin/feat/x-pr-a --not s1") return {};
      return undefined;
    };
    const runner = scripted(script);
    const lane = { spec: "x", specBranch: "feat/x", laneOpen: false };
    const seen: Seen = { tips: { "feat/x-pr-a": TRACKED, "feat/x": "s1" } };
    expect(verdictOf(runner, seen, { plan: planOf({ layout, lane }) })).toEqual({ kind: "unopened", branch: "feat/x", opensAfter: ["2"] });
    checkReadFailures(runner, script, seen, { plan: planOf({ layout, lane }) });
  });

  test("mixed commits on main block only for this plan and explicitly requested companions", () => {
    const main = { branch: "main" };
    const script: Script = (command, argv) => {
      if (command === "git rev-parse HEAD") return { stdout: "h1" };
      if (command === "git --no-replace-objects merge-base h1 m1") return { stdout: "b1" };
      if (command.startsWith("git --literal-pathspecs ls-tree")) return { stdout: "100644 blob id\tdocs/specs/y/design.md\0" };
      if (command.startsWith("git --no-replace-objects diff")) return { stdout: "src/app.ts\0docs/specs/y/design.md\0" };
      return branchRepo(command, argv);
    };
    const runner = scripted(script);
    expect(verdictOf(runner, {}, main).kind).toBe("main");
    checkReadFailures(runner, script, {}, main);
    expect(verdictOf(scripted(script), {}, { ...main, also: ["docs/specs/y/design.md"] })).toEqual({ kind: "blocked", open: ["pending-docs"] });
  });
});

// Every read a safe verdict rests on, failed in turn, must block. Skipped: a call that already failed on the
// happy path, and the last-snapshot lookup, which falls back to the merge-base, a wider base.
describe("gatherCloseFacts under failure", () => {
  const paths: Array<[string, Seen, "pr" | "main"]> = [
    ["an open PR", OPEN_PR, "pr"],
    ["a squash-merged PR whose branch is gone", MERGED_PR, "main"],
  ];

  for (const [name, seen, safe] of paths) {
    test(`${name}: safe on the happy path, blocked when any one read fails`, () => {
      const happy = scripted(branchRepo);
      expect(verdictOf(happy, seen).kind).toBe(safe);
      checkReadFailures(happy, branchRepo, seen);
      expect(happy.calls.length).toBeGreaterThan(6);
    });
  }
});
