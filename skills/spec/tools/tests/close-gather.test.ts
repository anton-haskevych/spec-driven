import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { RunOptions, RunResult, Runner } from "../core/run";
import type { PhaseState, SpecState } from "../core/spec-state";
import { CLOSE_FETCH_TIMEOUT_MS, gatherCloseFacts } from "../close/gather";
import type { CloseScope, ScopePlan } from "../close/scope";
import { closeVerdict } from "../close/verdict";
import { ghClient } from "../pr/gh";
import { specLayout } from "../pr/groups";
import { phaseEdges, phaseState } from "./factories";
import { ghPrViewJson } from "./pr-factories";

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

const fetchArgs = (name: string) => ["-q", "--no-tags", "origin", `+refs/heads/${name}:refs/remotes/origin/${name}`];
const fetchCommand = (name: string) => `git fetch ${fetchArgs(name).join(" ")}`;

// The branch's two commits are on origin under its own name; a squash merge put them on main as one new commit.
function branchRepo(pr: Reply, branchFetch: Reply = {}): Script {
  return (command, argv) => {
    if (command === fetchCommand("main")) return {};
    if (command === fetchCommand("feat/x-pr-a")) return branchFetch;
    if (command.startsWith("gh pr view feat/x-pr-a")) return pr;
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
}

// What is checked for keys before anything leaves.
const PATCHES = "git -c core.quotePath=false -c log.showRoot=true log";
const COMMON_DIR = "git rev-parse --path-format=absolute --git-common-dir";
const NO_PR: Reply = { code: 1, stderr: 'no pull requests found for branch "feat/x-pr-a"' };
const OPEN_PR: Reply = { stdout: ghPrViewJson({ number: 12, state: "OPEN", headRefName: "feat/x-pr-a", headRefOid: "h1" }) };
const MERGED_PR: Reply = { stdout: ghPrViewJson({ number: 12, state: "MERGED", headRefName: "feat/x-pr-a", headRefOid: "h1" }) };
const GONE: Reply = { code: 128, stderr: "fatal: couldn't find remote ref feat/x-pr-a" };

function verdictOf(runner: Runner, extra: Partial<CloseScope> = {}) {
  const verdict = closeVerdict(gatherCloseFacts({ git: gitAt("/repo", runner), gh: ghClient("/repo", runner) }, scope(extra)));
  return verdict.kind === "safe" ? verdict.where : { kind: verdict.kind, open: verdict.open.map(({ code }) => code) };
}

function checkReadFailures(happy: ReturnType<typeof scripted>, script: Script, extra: Partial<CloseScope> = {}) {
  for (const [index, call] of happy.calls.entries()) {
    if (call.code !== 0 || call.argv.join(" ").startsWith("git log -1 --format=%H")) continue;
    expect(verdictOf(scripted(script, index), extra).kind, call.argv.join(" ")).toBe("blocked");
  }
}

describe("gatherCloseFacts", () => {
  test("a pushed branch with an open PR is that PR", () => {
    expect(verdictOf(scripted(branchRepo(OPEN_PR)))).toEqual({ kind: "pr", branch: "feat/x-pr-a", pr: 12 });
  });

  test("a pushed branch mid-group with no PR is unopened", () => {
    expect(verdictOf(scripted(branchRepo(NO_PR)))).toEqual({ kind: "unopened", branch: "feat/x-pr-a", opensAfter: ["2"] });
  });

  test("a squash-merged PR whose remote branch is gone is main: its head says the commits landed", () => {
    expect(verdictOf(scripted(branchRepo(MERGED_PR, GONE)))).toEqual({ kind: "main" });
  });

  test("a branch origin doesn't have counts every commit, whatever its stale tracking ref says", () => {
    expect(verdictOf(scripted(branchRepo(NO_PR, GONE)))).toMatchObject({ kind: "blocked", open: ["unpushed"] });
  });

  test("fetches only the default branch and this branch, each with the time limit", () => {
    const runner = scripted(branchRepo(OPEN_PR));
    verdictOf(runner);
    const fetches = runner.calls.filter((call) => call.argv[1] === "fetch");
    expect(fetches.map((call) => call.argv.slice(2))).toEqual([fetchArgs("main"), fetchArgs("feat/x-pr-a")]);
    expect(fetches.every((call) => call.options.timeoutMs === CLOSE_FETCH_TIMEOUT_MS)).toBe(true);
  });

  test("a default-branch fetch that runs out of time reads slow, not offline", () => {
    const slow = branchRepo(OPEN_PR);
    const runner = scripted((command, argv) => (command === fetchCommand("main") ? { code: 1, stderr: `timed out after ${CLOSE_FETCH_TIMEOUT_MS} ms` } : slow(command, argv)));
    expect(verdictOf(runner)).toMatchObject({ kind: "blocked", open: ["slow"] });
  });

  test("a lane merged back reads the spec branch's PR, unopened while lane phases remain", () => {
    const layout = specLayout(state([grouped("1", "A", { done: true }), grouped("2", "B")]), { cutFrom: "c0", shipAlone: [] });
    const script: Script = (command) => {
      if (["main", "feat/x", "feat/x-pr-a"].some((name) => fetchCommand(name) === command)) return {};
      if (command === COMMON_DIR) return { stdout: "/repo/.git\n" };
      if (command.startsWith("gh pr view feat/x ")) return { code: 1, stderr: 'no pull requests found for branch "feat/x"' };
      if (command.startsWith("git --no-optional-locks status")) return { stdout: "" };
      if (command.startsWith("git rev-list --count HEAD --not refs/remotes/origin/main")) return { stdout: "0" };
      if (command === "git rev-parse --verify --quiet refs/remotes/origin/main^{commit}") return { stdout: "m1\n" };
      if (command === "git merge-base HEAD m1") return { stdout: "b1\n" };
      if (command.startsWith("git log -1 --format=%H")) return { stdout: "" };
      if (command.startsWith("git diff --name-status")) return { stdout: "" };
      if (command === "git rev-parse HEAD") return { stdout: "l1\n" };
      if (command === "git --no-replace-objects rev-list -1 l1 refs/remotes/origin/feat/x-pr-a --not refs/remotes/origin/feat/x") return {};
      return undefined;
    };
    const runner = scripted(script);
    const lane = { spec: "x", specBranch: "feat/x", laneOpen: false };
    expect(verdictOf(runner, { plan: planOf({ layout, lane }) })).toEqual({ kind: "unopened", branch: "feat/x", opensAfter: ["2"] });
    checkReadFailures(runner, script, { plan: planOf({ layout, lane }) });
  });

  test.each([["src/app.ts\0docs/specs/x/design.md\0", "code-on-main"], ["docs/journals/a.md\0docs/specs/x/design.md\0", "code-on-main"], ["docs/journals/a.md\0", undefined]])("the main checkout names what it won't push, and journals alone keep nobody: %j", (paths, open) => {
    const runner = scripted((command) => {
      if (command === fetchCommand("main")) return {};
      if (command === COMMON_DIR) return { stdout: "/repo/.git\n" };
      if (command.startsWith("git --no-optional-locks status")) return { stdout: "" };
      if (command.startsWith("git rev-list --count HEAD --not refs/remotes/origin/main")) return { stdout: "1" };
      if (command === "git rev-parse HEAD" || command.startsWith(PATCHES)) return { stdout: "" };
      if (command.startsWith("git log --no-merges")) return { stdout: paths };
      return undefined;
    });
    expect<unknown>(verdictOf(runner, { branch: "main" })).toEqual(open === undefined ? { kind: "main" } : { kind: "blocked", open: [open] });
  });
});

// Every read a safe verdict rests on, failed in turn, must block. Skipped: a call that already failed on the
// happy path, and the last-snapshot lookup, which falls back to the merge-base, a wider base.
describe("gatherCloseFacts under failure", () => {
  const paths: Array<[string, Script, "pr" | "main"]> = [
    ["an open PR", branchRepo(OPEN_PR), "pr"],
    ["a squash-merged PR whose branch is gone", branchRepo(MERGED_PR, GONE), "main"],
  ];

  for (const [name, script, safe] of paths) {
    test(`${name}: safe on the happy path, blocked when any one read fails`, () => {
      const happy = scripted(script);
      expect(verdictOf(happy).kind).toBe(safe);
      checkReadFailures(happy, script);
      expect(happy.calls.length).toBeGreaterThan(6);
    });
  }
});
