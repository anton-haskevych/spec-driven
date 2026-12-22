import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { crewCheck } from "../commands/crew/check";
import { agentList, turn } from "./crew-check-fixture";
import { claudeWorkersIn, fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env } from "./crew-tick-fast";
import { liveSession } from "./factories";

let tree: ReturnType<typeof crewTree>;
beforeEach(() => { tree = crewTree(); });
afterEach(() => tree.cleanup());

function babysitter(text: string) {
  const root = realpathSync(tree.root);
  const cwd = join(root, "tree-a");
  const id = "f1a579ba";
  const sessionId = id + "-0000";
  tree.run({ launched: [{ id, title: "checkout babysit A", at: "2000-01-01T00:00:00Z" }] });
  tree.write("home/projects/-tree-a/" + sessionId + ".jsonl", turn(text));
  const deps = fastCrewDeps(root, {
    claudeHome: join(root, "home"), claude: agentList(cwd), sessions: [liveSession({ sessionId, cwd })],
    gitAnswers: [[["git", "remote", "get-url", "origin"], { code: 2 }], [["git", "--no-optional-locks", "worktree", "list", "--porcelain"],
      { stdout: "worktree " + cwd + "\nHEAD " + "a".repeat(40) + "\nbranch refs/heads/feat/checkout-pr-a\n\n" }]],
  });
  return { root, cwd, id, sessionId, deps };
}

test("a babysitter holding its PR claim is waiting, whatever the roster says", async () => {
  const { root, cwd, id, sessionId, deps } = babysitter("Waiting on CI.");
  tree.write(".git/spec-board/claims/checkout#pr-A.json", JSON.stringify({
    spec: "checkout", phase: "pr-A", sessionId, workspace: cwd, branch: "feat/checkout-pr-a", claimedAt: "2026-10-12T20:00:00Z",
  }));
  expect(await crewCheck(root, [id], deps)).toBe("Close-out: waiting (pr-A claim live)");
});

test("a babysitter that released its claim reports its final line", async () => {
  const { root, id, deps } = babysitter("Merged #31 checkout A");
  expect(await crewCheck(root, [id], deps)).toBe("Close-out: ok · Merged #31 checkout A");
});

test("an id the overseer did not launch is refused before reading the roster", async () => {
  const { root, deps } = babysitter("Merged #31 checkout A");
  expect(await crewCheck(root, ["6c003866"], deps)).toBe("crew check: 6c003866 is not in any run's ## Launched; the overseer closes out only its own sessions");
  expect(deps.runner.calls.some(([tool]) => tool === "claude")).toBeFalse();
});

test("a worker with no job left is named as not running, and one that just started is not judged", async () => {
  const { root, id, deps } = babysitter("Merged #31 checkout A");
  Object.assign(deps, { machine: { automatic: true, host: "mac", directory: () => join(root, "machine") }, env });
  deps.agents = () => ({ ok: true, value: [] });
  deps.workers = { ...deps.workers, claude: () => claudeWorkersIn(deps) };
  const run = deps.runner.run;
  deps.runner.run = (argv, options) => argv[0] === "claude" ? { code: 0, stdout: "[]", stderr: "" } : run(argv, options);
  expect(await crewCheck(root, [id], deps)).toBe("crew check: checkout babysit A · " + id
    + " not running (no job or process left). Cannot tell whether its work landed: the board has no PR for group A. The next tick closes it");
  tree.run({ launched: [{ id, title: "checkout babysit A", at: "2026-10-12T21:59:30-07:00" }] });
  expect(await crewCheck(root, [id], deps)).toContain("cannot be judged: just started");
});
