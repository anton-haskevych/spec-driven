import type { Git } from "../core/git";
import type { Runner } from "../core/run";
import { GATES_FILE, parseGates } from "../playbook/gates";
import type { PreparedLane } from "./managed-lane";
import { cleanLane } from "./managed-lane-scope";

export type LaneCommands = ReadonlyMap<string, readonly string[]>;

export function gateSteps(text: string, gates: readonly string[], commands: LaneCommands) {
  const sections = parseGates(text);
  const steps = [];
  for (const gate of gates) {
    const tasks = sections.get(gate.toLowerCase());
    if (!tasks?.length) return;
    for (const task of tasks) {
      const argv = commands.get(task);
      if (!argv?.length || !argv[0] || !argv.every(arg => typeof arg === "string" && !arg.includes("\0"))) return;
      steps.push({ gate, task, argv: [...argv] });
    }
  }
  return steps.length ? steps : undefined;
}

export function checkLane(git: Git, prepared: PreparedLane, dir: string, deps: { runner: Runner; commands: LaneCommands }) {
  const { request, tips, gates } = prepared;
  const policy = git.out(["show", tips.main + ":" + GATES_FILE]);
  const tree = git.out(["rev-parse", "--verify", request.head + "^{tree}"]);
  if (!tree.ok || !policy.ok || !git.out(["diff", "--quiet", tips.main, request.head, "--", GATES_FILE]).ok) return;
  const steps = gateSteps(policy.value, gates, deps.commands);
  if (!steps) return;
  const results = [];
  for (const step of steps) {
    if (!cleanLane(git, request).ok) return;
    const result = deps.runner.run([...step.argv], { cwd: dir, env: { GIT_NO_REPLACE_OBJECTS: "1" }, timeoutMs: 120_000 });
    if (result.code !== 0 || !cleanLane(git, request).ok) return;
    results.push({ ...step, code: result.code });
  }
  return { tree: tree.value, results };
}
