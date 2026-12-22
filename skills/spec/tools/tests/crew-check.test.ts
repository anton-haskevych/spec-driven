import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { crewCheck } from "../commands/crew/check";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env } from "./crew-tick-fast";

let tree: ReturnType<typeof crewTree>;
beforeEach(() => { tree = crewTree(); });
afterEach(() => tree.cleanup());

function babysitter() {
  const root = realpathSync(tree.root);
  const id = "f1a579ba";
  tree.run({ launched: [{ id, title: "checkout babysit A", at: "2000-01-01T00:00:00Z" }] });
  const deps = fastCrewDeps(root, { env, claude: [[["claude", "agents"], { stdout: "[]" }]],
    gitAnswers: [[["git", "remote", "get-url", "origin"], { code: 2 }]],
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
  return { root, id, deps };
}

test("an id the overseer did not launch is refused before reading the roster", async () => {
  const { root, deps } = babysitter();
  expect(await crewCheck(root, ["6c003866"], deps)).toBe("crew check: 6c003866 is not in any run's ## Launched; the overseer closes out only its own sessions");
  expect(deps.runner.calls.some(([tool]) => tool === "claude")).toBeFalse();
});

test("a worker with no job left is named as not running, and one that just started is not judged", async () => {
  const { root, id, deps } = babysitter();
  expect(await crewCheck(root, [id], deps)).toBe("crew check: checkout babysit A · " + id
    + " not running (no job or process left). Cannot tell whether its work landed: the board has no PR for group A. The next tick closes it");
  tree.run({ launched: [{ id, title: "checkout babysit A", at: "2026-10-12T21:59:30-07:00" }] });
  expect(await crewCheck(root, [id], deps)).toContain("cannot be judged: just started");
});
