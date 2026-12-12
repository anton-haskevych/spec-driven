import { expect, test } from "bun:test";
import { runClaudePairedProgress, validClaudeProgress, type ClaudeProgressAuthority } from "../runtime/claude/paired-progress";
import { legacyClaudeRef } from "../sessions/own";

type Scope = Parameters<ClaudeProgressAuthority["authorize"]>[0];
type Decision = Extract<Awaited<ReturnType<ClaudeProgressAuthority["authorize"]>>, { ok: true }>["value"];

function fixture() {
  const cwd = "/work";
  const own = legacyClaudeRef("caller");
  const assetsAtEntry = { root: "/claude", version: "1.0.0", revision: "sha256:" + "a".repeat(64) };
  const caller = {
    kind: "claude-entry", selectionId: "command", ref: own, pid: 42, procStart: "start",
    cwd, common: "/work/.git", gitDir: "/work/.git", scope: "user", assetsAtEntry,
  } as const;
  const confirmation = {
    own, cwd, holder: { host: "local", user: "user" }, originKey: "origin", plan: "files", recordHead: null,
    spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", docs: "main",
    head: "b".repeat(40), main: "c".repeat(40),
  } as const;
  const generation = "pair";
  const scope = {
    caller, confirmation, generation, head: confirmation.head, selectionId: "init", orientation: "a".repeat(64),
    receipt: { schema: 1, binding: "binding", pickup: "phase", nonce: "nonce", claim: "claim",
      registration: { kind: "registered", sha: "d".repeat(40) } },
    action: "update", request: "update checkout phase 4", plan: "files", task: "#1", item: "Finish",
    evidence: "tests/checkout.ts", version: "f".repeat(64), complete: true,
    paths: ["docs/specs/checkout/phases/phase-4.md", "docs/specs/checkout/progress.md"],
  } satisfies Scope;
  const decision: Decision = {
    scope: structuredClone(scope), approved: true, unanswered: false, turn: "tick",
    stageB: {
      receipt: scope.receipt, orientation: scope.orientation,
      pickup: { kind: "confirmed-resume", approved: true, unanswered: false, completed: "orientation", turn: "confirm",
        scope: { action: "confirm", generation, confirmation, request: "resume checkout 4", packDigest: "e".repeat(64),
          receipt: { ...caller, selectionId: "pickup" },
          codex: { ...assetsAtEntry, root: "/codex", id: "spec-driven@spec-driven-marketplace", enabled: true } } },
    },
  };
  return { scope, decision };
}

test("Claude task approval binds the edit, completion, caller and confirmed pickup to a distinct turn", () => {
  const { scope, decision } = fixture();
  expect(validClaudeProgress(scope, decision)).toBeTrue();
  for (const turn of ["", "orientation", "confirm", "pickup", "init", "command", "caller", "a\nb"]) {
    expect(validClaudeProgress(scope, { ...decision, turn })).toBeFalse();
  }
  for (const change of [{ approved: false }, { unanswered: true }, { publish: true },
    { stageB: { ...decision.stageB, orientation: "bad" } }]) {
    expect(validClaudeProgress(scope, { ...decision, ...change })).toBeFalse();
  }
  for (const change of [{ task: "#2" }, { item: "Other" }, { version: "other" }, { evidence: "other/file" },
    { complete: false }, { paths: scope.paths.slice(0, 1) }, { head: "other" }, { generation: "other" },
    { request: "handoff checkout 4" }, { caller: { ...scope.caller, procStart: "other" } },
    { receipt: { ...scope.receipt, claim: "other" } }]) {
    expect(validClaudeProgress(scope, { ...decision, scope: { ...scope, ...change } })).toBeFalse();
  }
});

test("Claude progress refuses skipped registration, implicit targets and authority in the request", async () => {
  const { scope: { caller: { cwd }, request, receipt, generation, task, evidence, action } } = fixture();
  let calls = 0;
  const unexpected = async () => { calls++; throw Error("unexpected authority read"); };
  const authority: ClaudeProgressAuthority = { read: unexpected, authorize: unexpected };
  const input = { cwd, request, receipt, generation, task, evidence, action };
  for (const change of [{ request: "update checkout" }, { request: "resume checkout 4" },
    { request: "update checkout 4 --confirmed" }, { approved: true }, { note: "publish" }, { generation: "" },
    { task: " " }, { evidence: "one\n- [x] another" }, { evidence: "" },
    { receipt: { ...receipt, registration: { kind: "skipped", reason: "board-off" } as const } }]) {
    expect((await runClaudePairedProgress({ ...input, ...change }, authority)).ok).toBeFalse();
  }
  expect(calls).toBe(0);
});
