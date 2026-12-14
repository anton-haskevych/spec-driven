import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { confirmActiveClaudePlan, prepareActiveClaudePlan, type ClaudePlanAuthority } from "../runtime/claude/active-plan";
import { SPEC } from "./join-fixtures";

const home = homedir();
const cwd = process.cwd();
assert.equal(Bun.main, join(home, "claude-package/skills/spec/tools/spec.ts"));
assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
const joining = process.env.FIXTURE_MODE !== "edit";
assert.equal(await Bun.stdin.text(), (joining ? "join " : "update ") + SPEC + "\n");
const step = process.env.FIXTURE_STEP;
const turn = process.env.FIXTURE_TURN;
const lock = join(cwd, ".git/spec-board/workspace.lock");
const independent: ClaudePlanAuthority = { async authorize(scope, signal) {
  assert(!signal.aborted);
  assert.equal(scope.caller.kind, "claude-entry");
  assert.equal(scope.caller.selectionId, scope.selectionId);
  assert.equal(scope.caller.pid, process.ppid);
  if (joining) {
    assert.equal(scope.operation.action, "join");
    assert.equal(scope.request.action, "join");
    assert(scope.banner);
    assert.equal(scope.banner.path, "docs/specs/" + SPEC + "/progress.md");
    assert(scope.banner.text.includes(scope.banner.line));
    assert(scope.question.includes(scope.banner.line));
    assert.equal(scope.transition.from, scope.banner.existing ? 1 : null);
    assert.equal(scope.transition.to, 1);
    assert.equal(scope.transition.changes.length === 0, scope.banner.existing);
  } else {
    assert.equal(scope.operation.action, "plan");
    assert.equal(scope.request.action, "edit");
    assert.equal(scope.transition.from, 1);
    assert.equal(scope.transition.to, 2);
    assert(scope.question.includes("Approved wording"));
  }
  assert(turn);
  if (step === "dirty" && existsSync(lock)) {
    assert(scope.published);
    writeFileSync(join(cwd, scope.published.path), "Local progress in flight.\n");
  }
  if (step === "decline") return { ok: false, reason: "unapproved" };
  if (step === "mutate") {
    if (scope.banner) scope.banner.text = "other";
    else scope.transition.changes.length = 0;
  }
  if (step === "replace") {
    const file = join(home, ".claude/sessions", process.ppid + ".json");
    const caller = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...caller, sessionId: crypto.randomUUID() }));
  }
  const approved = step !== "withdraw" || !existsSync(lock);
  return { ok: true, value: { scope, turn, approved, unanswered: false } };
} };
const result = step === "question"
  ? await prepareActiveClaudePlan(joining ? { action: "join", spec: SPEC }
    : { action: "edit", spec: SPEC, task: "Alpha", text: "Approved wording" })
  : await confirmActiveClaudePlan(independent);
console.log(JSON.stringify(result));
process.exit(0);
