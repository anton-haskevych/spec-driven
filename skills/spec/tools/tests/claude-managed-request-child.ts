import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { serveClaudeManagedRequest, type ClaudeManagedRequest } from "../runtime/claude/managed-request";
import type { ClaudeApprovals } from "../runtime/claude/managed-request-authority";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { legacyClaudeRef } from "../sessions/own";

export type FixtureGrant = {
  session: string; action: ClaudeManagedRequest["action"]; generation: string; head: string;
  completed: string; turn: string; note?: string; approved: boolean; unanswered: boolean; retryOf?: string;
  phase?: string; purpose?: "sync" | "start";
};

// Test controller only. Its grant comes from the parent fixture independently of the CLI transcript.
const cwd = process.cwd();
const home = homedir();
assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
assert.equal(Bun.main, join(home, "claude-package/skills/spec/tools/spec.ts"));
assert.deepEqual(Bun.argv.slice(2), ["context", "-"]);
const origin = gitAt(cwd, systemRunner).out(["remote", "get-url", "origin"]);
assert(origin.ok && realpathSync(origin.value) === join(cwd, "../origin.git"));
assert(process.env.FIXTURE_GRANT);
const grant: FixtureGrant = JSON.parse(process.env.FIXTURE_GRANT);
if (process.env.FIXTURE_STOP_BEFORE_SEND === "1") {
  assert.equal(process.env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(grant.action, "handoff");
  assert(!grant.retryOf);
  const file = entryFile(gitAt(cwd, systemRunner), legacyClaudeRef(grant.session), { spec: "alpha", phase: "1" });
  assert(file.ok);
  const lock = join(cwd, ".git/spec-board/workspace.lock");
  const run = systemRunner.run.bind(systemRunner);
  systemRunner.run = (argv, options) => {
    if (argv[0] === "git" && (argv[1] === "push" || (existsSync(file.value + ".handoff") && !existsSync(lock))))
      return { code: 1, stdout: "", stderr: "stopped before publication" };
    return run(argv, options);
  };
}
const denied = { ok: false, reason: "No matching fixture grant" } as const;
const approvals: ClaudeApprovals = {
  async pickup({ scope, completed, turn }) {
    const { confirmation, receipt } = scope;
    return grant.action === "resume" && receipt.ref.id === grant.session && grant.generation === scope.generation
      && grant.completed === completed && grant.turn === turn && grant.approved && !grant.unanswered
      && confirmation.spec === "alpha" && confirmation.phase === "1" && confirmation.head === grant.head
      ? { ok: true, value: true } : denied;
  },
  async firstStart({ scope, completed, turn }) {
    const { confirmation, receipt, firstStart } = scope;
    return grant.action === "resume" && receipt.ref.id === grant.session && grant.generation === scope.generation
      && grant.completed === completed && grant.turn === turn && grant.approved && !grant.unanswered
      && confirmation.spec === "alpha" && confirmation.phase === "2" && grant.phase === "2" && confirmation.head === grant.head
      && confirmation.fresh && firstStart?.prior === "1" && firstStart.step === grant.purpose
      ? { ok: true, value: true } : denied;
  },
  async handoff(scope, stageB) {
    const { approved, unanswered, turn } = grant;
    if (scope.action !== grant.action || scope.head !== grant.head || scope.note !== grant.note
      || (scope.action === "handoff" ? scope.retry?.turn : undefined) !== grant.retryOf
      || scope.caller.ref.id !== grant.session || scope.selectionId !== scope.caller.selectionId
      || scope.generation !== grant.generation || stageB.pickup.completed !== grant.completed
      || scope.confirmation.spec !== "alpha" || scope.confirmation.phase !== (grant.phase ?? "1")) return denied;
    return { ok: true, value: { scope, stageB, turn, approved, unanswered } };
  },
};
await serveClaudeManagedRequest(approvals);
