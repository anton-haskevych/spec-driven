import { expect, test } from "bun:test";
import { phaseDocPath } from "../plan/kinds";
import { runClaudePairedHandoff, validClaudeHandoff, type ClaudeHandoffAuthority } from "../runtime/claude/paired-handoff";
import { legacyClaudeRef } from "../sessions/own";
import { claimDocument } from "./runtime-claim-factories";

type Decision = Extract<Awaited<ReturnType<ClaudeHandoffAuthority["authorize"]>>, { ok: true }>["value"];

function fixture(action: "publish" | "reconcile") {
  const cwd = "/work";
  const generation = "writers";
  const own = legacyClaudeRef("caller");
  const holder = { user: "user", host: "local" };
  const revision = "sha256:" + "a".repeat(64);
  const assetsAtEntry = { root: "/claude", version: "1.0.0", revision };
  const caller = {
    kind: "claude-entry", selectionId: "command", ref: own, pid: 42, procStart: "start",
    cwd, common: "/work/.git", gitDir: "/work/.git", scope: "user", assetsAtEntry,
  } as const;
  const spec = "checkout";
  const phase = "4";
  const branch = "feat/checkout";
  const confirmation = {
    own, cwd, holder, originKey: "origin", plan: "joined", recordHead: "1".repeat(40),
    spec, phase, branch, defaultBranch: "main", docs: "main", head: "b".repeat(40), main: "c".repeat(40),
  } as const;
  const head = "d".repeat(40);
  const base = "e".repeat(40);
  const tip = action === "publish" ? base : "f".repeat(40);
  const note = "Check the remaining tests.\n";
  const local = claimDocument({ ref: own, workspace: cwd, spec, phase, branch });
  const expected = { originKey: "origin", local, remote: { holder, document: structuredClone(local), sha: "2".repeat(40) } };
  const operation = { action: "note", spec, phase, generation, note, expected, phaseVersion: "3".repeat(40) } as const;
  const recovery = { mode: "reconcile", n: 1, attempt: { commit: tip, nonce: crypto.randomUUID() }, head, base } as const;
  const board = {
    own, cwd, holder, revision, operation, selectionId: "init", runtime: "claude", common: caller.common,
    claudeRoot: "/claude", codexRoot: "/codex", executionPath: "/claude", ...(action === "reconcile" && { recovery }),
  } as const;
  const scope = {
    action, request: "handoff checkout 4", generation, confirmation, caller, selectionId: "init", board,
    orientation: "a".repeat(64), path: phaseDocPath(spec, phase), head, note,
    receipt: { schema: 1, nonce: "nonce", binding: "binding", claim: "claim", pickup: "pickup",
      registration: { kind: "registered", sha: base } },
    history: { board: tip, main: confirmation.main, commits: [{ sha: head, files: ["src/work.ts"] }] },
    destination: { originKey: "origin", branch, docs: "main", release: true, endRegistration: true },
  } satisfies Decision["scope"];
  const decision: Decision = {
    scope: structuredClone(scope), approved: true, unanswered: false, turn: "answer",
    stageB: {
      receipt: scope.receipt, orientation: scope.orientation,
      pickup: { kind: "confirmed-resume", approved: true, unanswered: false, turn: "confirm", completed: "orientation",
        scope: { action: "confirm", request: "resume checkout 4", generation, confirmation, packDigest: "a".repeat(64),
          receipt: { ...caller, selectionId: "resume-entry" },
          codex: { ...assetsAtEntry, id: "spec-driven@spec-driven-marketplace", root: "/codex", enabled: true } } },
    },
  };
  return { scope, decision };
}

test.each(["publish", "reconcile"] as const)("Claude joined %s approval covers the exact note, claim, process and tips", action => {
  const { scope, decision } = fixture(action);
  expect(validClaudeHandoff(scope, decision)).toBeTrue();
  const { caller, board, history, destination } = scope;
  const { operation, recovery } = board;
  const { expected } = operation;
  const change = { ...expected.remote, sha: "9".repeat(40) };
  for (const delta of [
    { action: action === "publish" ? "reconcile" as const : "publish" as const },
    { note: "different" }, { history: { ...history, board: "other" } }, { history: { ...history, commits: [] } },
    { destination: { ...destination, branch: "main" } }, { caller: { ...caller, procStart: "later" } },
    { board: { ...board, holder: { ...board.holder, host: "other" } } },
    { board: { ...board, operation: { ...operation, phaseVersion: "other" } } },
    { board: { ...board, operation: { ...operation, expected: { ...expected, remote: change } } } },
    { board: { ...board, recovery: recovery ? { ...recovery, n: 2 } : undefined } },
  ]) expect(validClaudeHandoff(scope, { ...decision, scope: { ...scope, ...delta } })).toBeFalse();
  for (const turn of ["init", "confirm", "orientation", "caller", "command"]) {
    expect(validClaudeHandoff(scope, { ...decision, turn })).toBeFalse();
  }
});

test("joined inputs cannot supply authority, replace the phase or hide a question in the note", async () => {
  const { scope: { generation, request, receipt, note } } = fixture("publish");
  const input = { action: "publish", cwd: "/work", request, generation, receipt, note } as const;
  let reads = 0;
  const refuse = async () => { reads++; throw Error("unexpected evidence read"); };
  for (const change of [{ request: "resume checkout 4" }, { request: "handoff checkout" }, { approved: true },
    { phaseVersion: "other" }, { note: "" }, { note: note + "\n## Needs you\n- Is it ready?" }]) {
    expect((await runClaudePairedHandoff({ ...input, ...change }, { read: refuse, authorize: refuse })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});
