import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { ClaudeCaptureDeps } from "../runtime/claude/active-capture";
import { witnessClaudeReview } from "../runtime/claude/review-witness";
import { inspectCandidate } from "../runtime/codex/candidate";
import { legacyClaudeRef } from "../sessions/own";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import { liveSession } from "./factories";
import { asyncStubRunner, strictRunner } from "./stub-runner";
import type { Tree } from "./tree";

export function reviewCaller(tree: Tree, cwd: string, spec: string, procStart = "Fri Dec 11 22:00:01 2026") {
  const home = realpathSync(tree.root);
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok) throw Error(assets.reason);
  const { root, version } = assets.value;
  const main = join(root, "skills/spec/tools/spec.ts");
  const pid = process.ppid + 1;
  const ref = legacyClaudeRef(crypto.randomUUID());
  const common = join(cwd, ".git");
  const session = liveSession({ pid, procStart, sessionId: ref.id, cwd, status: "busy" });
  const register = () => tree.write("sessions/current.json", JSON.stringify(session));
  register();
  const file = tree.write("projects/-work/" + ref.id + ".jsonl", "");
  const turns = nativeTurns(file, cwd, ref.id);
  const prompt = "/spec-driven:spec review " + spec;
  const promptId = crypto.randomUUID();
  const firstTurn = turns.user(prompt, { promptId, turnPromptId: promptId });
  const deps: ClaudeCaptureDeps = {
    claudeHome: home,
    entry: () => ({ cwd, main, argv: [process.execPath, main, "context", "-"], env: {} }),
    runner: strictRunner([
      [["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--absolute-git-dir"],
        { stdout: [cwd, common, common, ""].join("\n") }],
      [["ps", "-o", "pid=,lstart=", "-p", String(pid)], { stdout: pid + " " + procStart + "\n" }],
      [["ps", "-o", "ppid=", "-p", String(process.ppid)], { stdout: String(pid) }],
    ]),
    marketplace: asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([
      { id: "spec-driven@spec-driven-marketplace", scope: "project", projectPath: cwd, enabled: true, installPath: root, version },
    ]) }]]),
  };
  const capture = (request = "review " + spec + "\n") => witnessClaudeReview(request, deps);
  return { capture, deps, turns, session, register, file, delivery: { ref, pid, procStart, cwd, firstTurn, promptId, prompt } };
}
