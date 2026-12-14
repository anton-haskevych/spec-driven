import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { runActiveClaudeHandoff, type ActiveHandoffAuthority } from "../runtime/claude/paired-handoff";
import { withSharedHandoffEvidence } from "../runtime/codex/shared-handoff";
import { nativeThread } from "./codex-fixture";

type Decision = Extract<Awaited<ReturnType<ActiveHandoffAuthority["authorize"]>>, { ok: true }>["value"];
type Input = Extract<Parameters<typeof runActiveClaudeHandoff>[0], { action: "publish" | "reconcile" }>;

export async function checkJoinedStep(input: Input, stageB: Decision["stageB"],
  deps: ClaudePairedDeps, file: string, scenario: string | undefined, changeProcess: (start?: string) => void) {
  const { cwd, action, note, receipt } = input;
  const { pickup } = stageB;
  const { confirmation } = pickup.scope;
  const git = gitAt(cwd, systemRunner);
  function run(...args: string[]) {
    const result = git.out(args);
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  assert.equal(confirmation.plan, "joined");
  assert(receipt.registration.kind === "registered");
  const version = run("rev-parse", receipt.registration.sha + ":" + phaseDocPath("checkout", "4"));
  const board = run("ls-remote", "origin", RECORD_REF).split("\t")[0];
  const head = run("rev-parse", "HEAD");
  let change: ((decision: Decision) => void) | undefined;
  let checks = 0;
  const authority: ActiveHandoffAuthority = {
    async authorize(scope) {
      assert(scope.action === action);
      assert.equal(scope.selectionId, scope.caller.selectionId);
      assert.equal(scope.history.board, board);
      assert.equal(scope.history.main, confirmation.main);
      assert.equal(scope.head, head);
      assert.deepEqual(scope.history.commits, scenario === "lost" ? [] : [{ sha: head, files: ["src/checkout.ts"] }]);
      assert.equal(scope.note, note);
      assert.equal(scope.path, phaseDocPath("checkout", "4"));
      assert.equal(scope.board.operation.phaseVersion, version);
      assert.deepEqual(scope.board.operation.expected.local?.claim.ref, confirmation.own);
      assert.deepEqual(scope.board.holder, confirmation.holder);
      assert.equal(scope.board.recovery?.mode, action === "publish" ? undefined : "reconcile");
      assert.deepEqual(scope.destination, { originKey: confirmation.originKey, branch: confirmation.branch,
        docs: "main", release: true, endRegistration: true });
      const decision: Decision = { scope, turn: action + "-turn", stageB: structuredClone(stageB), approved: true, unanswered: false };
      checks++;
      change?.(decision);
      return { ok: true, value: decision };
    },
  };
  const attempt = (op: Input = input) => runActiveClaudeHandoff(op, authority, deps);
  const refs = () => run("ls-remote", "origin");
  const before = refs();
  if (scenario === "work") {
    assert(!(await attempt({ ...input, receipt: { ...receipt, nonce: "different" } })).ok);
    assert(!(await attempt({ ...input, action: "reconcile" })).ok);
    assert.equal(checks, 0);
    change = decision => {
      assert(decision.scope.action === "publish");
      decision.scope.board.operation.phaseVersion = "9".repeat(40);
    };
    assert(!(await attempt()).ok);
    assert.equal(checks, 1);
    let replaced = false;
    change = () => {
      if (existsSync(join(cwd, ".git/spec-board/workspace.lock"))) {
        replaced = true;
        changeProcess("Fri Oct  2 22:53:33 2026");
      }
    };
    assert(!(await attempt()).ok);
    assert(replaced);
    changeProcess();
    change = undefined;
  } else if (action === "reconcile") {
    assert(!(await attempt({ ...input, action: "publish" })).ok);
    assert(!(await attempt({ ...input, note: "different" })).ok);
    assert.equal(checks, 0);
    change = decision => {
      assert(decision.scope.action === "reconcile" && decision.scope.board.recovery);
      decision.scope.board.recovery.attempt.commit = "9".repeat(40);
    };
    assert(!(await attempt()).ok);
    assert.equal(checks, 1);
    change = undefined;
  }
  assert.equal(refs(), before);
  assert(!existsSync(file + ".handoff"));
  let reads = 0;
  if (scenario === "inventory" || scenario === "external") {
    const connect = deps.managed.connect;
    const threads = new Map([["unrelated", deps.managed.claudeHome]]);
    if (scenario === "inventory") threads.set("project", cwd);
    deps.managed.connect = async options => {
      if (run("ls-remote", "origin", RECORD_REF).split("\t")[0] === board) return connect(options);
      return { ok: true, value: { close() {}, async request(method, params) {
        if (method === "thread/loaded/list") return { ok: true, value: { data: [...threads.keys()], nextCursor: null } };
        assert.equal(method, "thread/read");
        const id = String(params.threadId);
        const dir = threads.get(id);
        assert(dir);
        reads++;
        return { ok: true, value: nativeThread(id, dir) };
      } } };
    };
  }
  if (scenario === "inventory") {
    const { result, refusal } = await withSharedHandoffEvidence(() => runActiveClaudeHandoff(input, authority, deps, "record"));
    assert(reads >= 2);
    assert.deepEqual(refusal, { stage: "native-readers", reader: "inventory-scope" });
    assert(!result.ok);
    assert.equal(result.reason, "verify the exact shared entry, claim and committed phase note before handoff");
    assert(!existsSync(file + ".handoff"));
    return;
  }
  const result = scenario === "external" ? await runActiveClaudeHandoff(input, authority, deps, "record") : await attempt();
  if (scenario === "external") assert(reads > 1);
  assert(checks > 1);
  if (scenario === "lost" && action === "publish") {
    assert(!result.ok);
    assert.match(result.reason, /reconcile/);
    assert(!existsSync(file + ".handoff"));
  } else {
    if (!result.ok) throw Error(result.reason);
    assert(result.value !== true && result.value.kind === "unopened" && result.value.branch === confirmation.branch);
    assert(existsSync(file + ".handoff"));
  }
  const after = refs();
  assert(!(await attempt()).ok);
  assert.equal(refs(), after);
}
