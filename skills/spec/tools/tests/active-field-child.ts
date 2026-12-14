import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { confirmActiveClaudeField, prepareActiveClaudeField, type ClaudeFieldAuthority } from "../runtime/claude/active-field";
import { fieldText, type FieldRequest } from "../runtime/codex/field-request-target";

const home = homedir();
const cwd = process.cwd();
assert.equal(Bun.main, join(home, "claude-package/skills/spec/tools/spec.ts"));
assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
const { FIXTURE_STEP: step, FIXTURE_TURN: turn, FIXTURE_REQUEST: input } = process.env;
assert(input);
const request: FieldRequest = JSON.parse(input);
assert.equal(await Bun.stdin.text(), fieldText(request) + "\n");
const lock = join(cwd, ".git/spec-board/workspace.lock");
const authority: ClaudeFieldAuthority = { async authorize(scope, signal) {
  assert(!signal.aborted && turn);
  assert.equal(scope.runtime, "claude");
  assert.equal(scope.caller.kind, "claude-entry");
  assert.equal(scope.caller.pid, process.ppid);
  assert.equal(scope.caller.selectionId, scope.selectionId);
  assert.deepEqual(scope.request, request);
  assert.equal(scope.operation.action, request.action);
  assert(scope.question.includes(scope.tip));
  if (scope.operation.action === "sync") {
    assert("preview" in scope && "entries" in scope.preview);
    assert.equal(scope.preview.entries.length, 1);
    assert.deepEqual(scope.preview.entries[0]?.actor?.ref, scope.own);
  }
  if (step === "decline") return { ok: false, reason: "declined" };
  if (step === "mutate") scope.tip = "a".repeat(40);
  if (step === "replace") {
    const file = join(home, ".claude/sessions", process.ppid + ".json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), sessionId: crypto.randomUUID() }));
  }
  return { ok: true, value: { scope, turn, approved: step !== "withdraw" || !existsSync(lock), unanswered: false } };
} };
const result = step === "preview" ? await prepareActiveClaudeField(request) : await confirmActiveClaudeField(authority);
console.log(JSON.stringify(result));
process.exit(0);
