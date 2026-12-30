import { parseArgs } from "node:util";
import { gitAt, type Git } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { laneRefusal } from "../pr/load-layout";
import { authorSave, stopped, type SendResult } from "../publish/save";
import { sharedBranchSpec } from "../trees/naming";
import { needsHooks } from "../sync/outgoing-commits";
import { pushGate, sitsOn } from "../plan/push-gate";
import type { PhaseDeps } from "../plan/phase-writer";
import { readPlansAt } from "../plan/read-plans";
import { pushRecorder, type PushRecorder } from "../plan/record-push";
import { recordWorld } from "../plan/record-send";
import type { PushWatch } from "../publish/push-watch";
import { systemPhaseDeps } from "./phase/context";

export const PUSH_USAGE = "push [--cleared <commit>]…";

export function pushReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner, watch?: PushWatch, env = process.env): string {
  return pushResult(projectDir, args, runner, watch, env).report;
}

function pushResult(projectDir: string, args: readonly string[], runner: Runner, watch?: PushWatch, env = process.env): SendResult {
  const branch = defaultBranch(projectDir, runner), git = gitAt(projectDir, runner), cleared = clearedCommits(git, args);
  if (typeof cleared === "string") return stopped(cleared);
  if (!branch) return stopped("push: " + NO_DEFAULT_BRANCH);
  const refusal = cleared.length ? undefined : laneRefusal(projectDir, runner, "push");
  // A lane has no other way for these, and its own branch takes them.
  if (refusal && !needsHooks(git, "HEAD")) return stopped(refusal);
  return authorSave(git, branch, "push", pushGate(projectDir, { runner, env }, { fix: true, cleared }), undefined, watch);
}

function clearedCommits(git: Git, args: readonly string[]): string[] | string {
  try {
    const { values } = parseArgs({ args: [...args], options: { cleared: { type: "string", multiple: true } }, strict: true });
    const read = (values.cleared ?? []).map((name) => ({ name, commit: git.out(["rev-parse", "--verify", "-q", `${name}^{commit}`]) }));
    const unknown = read.find(({ commit }) => !commit.ok);
    return unknown ? `push: no commit ${unknown.name} here` : read.flatMap(({ commit }) => commit.ok ? [commit.value] : []);
  } catch {
    return `usage: ${PUSH_USAGE}`;
  }
}

export async function pushCommand(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  return withRecorder(projectDir, deps, watch => pushReport(projectDir, args, deps.runner, watch, deps.env));
}

export function sendBranch(projectDir: string, deps: PhaseDeps) {
  return withRecorder(projectDir, deps, watch => pushResult(projectDir, [], deps.runner, watch, deps.env));
}

async function withRecorder<T>(projectDir: string, deps: PhaseDeps, send: (watch?: PushWatch) => T) {
  const recorder = sitterRecorder(projectDir, deps);
  const report = send(recorder?.watch);
  await recorder?.send();
  return report;
}

// Only the folder that holds the final PR's claim speaks for its worker. Any other push onto the branch stays
// unexplained, and a release asks about it.
function sitterRecorder(projectDir: string, deps: PhaseDeps): PushRecorder | undefined {
  const head = gitAt(projectDir, deps.runner).out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const spec = head.ok ? sharedBranchSpec(head.value) : undefined;
  if (!head.ok || spec === undefined) return undefined;
  const doc = readPlansAt(projectDir, deps, deps.now()).joined(spec)?.spec;
  if (doc?.specBranch && sitsOn(projectDir, doc, head.value)) return pushRecorder(recordWorld(projectDir, deps), { spec, cutFrom: doc.specBranch.cutFrom, by: "sitter" });
  return undefined;
}
