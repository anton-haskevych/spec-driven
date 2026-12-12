import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runActiveClaudeHandoff, runClaudePairedHandoff, validClaudeHandoff, type ClaudeHandoffAuthority } from "../runtime/claude/paired-handoff";
import { legacyClaudeRef } from "../sessions/own";

type Scope = Parameters<ClaudeHandoffAuthority["authorize"]>[0];
type Decision = Extract<Awaited<ReturnType<ClaudeHandoffAuthority["authorize"]>>, { ok: true }>["value"];

function fixture() {
  const own = legacyClaudeRef("caller");
  const cwd = "/work";
  const generation = "writers";
  const assetsAtEntry = { root: "/claude", version: "1.0.0", revision: "sha256:" + "a".repeat(64) };
  const caller = {
    kind: "claude-entry", selectionId: "command", ref: own, pid: 42, procStart: "start",
    cwd, common: "/work/.git", gitDir: "/work/.git", scope: "user", assetsAtEntry,
  } as const;
  const confirmation = {
    own, cwd, holder: { user: "user", host: "local" }, originKey: "origin", plan: "files", recordHead: null,
    spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", docs: "main",
    head: "b".repeat(40), main: "c".repeat(40),
  } as const;
  const path = "docs/specs/checkout/in-flight/phase-4.md";
  const head = "d".repeat(40);
  const board = "e".repeat(40);
  const scope = {
    action: "handoff", request: "handoff checkout 4", generation, confirmation, caller, selectionId: "init",
    orientation: "a".repeat(64), path, head, note: "Complete.", noteTurn: "note",
    receipt: { schema: 1, nonce: "nonce", binding: "binding", claim: "claim", pickup: "pickup",
      registration: { kind: "registered", sha: board } },
    history: { board, main: confirmation.main, commits: [{ sha: "f".repeat(40), files: ["src/code.ts"] }, { sha: head, files: [path] }] },
    destination: { originKey: "origin", branch: confirmation.branch, docs: "main", release: true, endRegistration: true },
  } satisfies Scope;
  const decision: Decision = {
    scope: structuredClone(scope), approved: true, unanswered: false, turn: "publish",
    stageB: {
      receipt: scope.receipt, orientation: scope.orientation,
      pickup: { kind: "confirmed-resume", approved: true, unanswered: false, turn: "resume-reply", completed: "orientation",
        scope: { action: "confirm", request: "resume checkout 4", generation, confirmation, packDigest: "a".repeat(64),
          receipt: { ...caller, selectionId: "resume-entry" },
          codex: { ...assetsAtEntry, id: "spec-driven@spec-driven-marketplace", root: "/codex", enabled: true } } },
    },
  };
  return { scope, decision };
}

test("Claude publication needs a separate answered turn for the same approved pickup", () => {
  const { scope, decision } = fixture();
  expect(validClaudeHandoff(scope, decision)).toBeTrue();
  for (const turn of ["", " ", "caller", "command", "init", "resume-entry", "orientation", "resume-reply", "note", "a\nb"]) {
    expect(validClaudeHandoff(scope, { ...decision, turn })).toBeFalse();
  }
  for (const change of [{ approved: false }, { unanswered: true }, { extra: "push" }]) {
    expect(validClaudeHandoff(scope, { ...decision, ...change })).toBeFalse();
  }
  const { stageB } = decision;
  const { pickup } = stageB;
  for (const change of [{ orientation: "b".repeat(64) }, { receipt: { ...stageB.receipt, nonce: "other" } }]) {
    expect(validClaudeHandoff(scope, { ...decision, stageB: { ...stageB, ...change } })).toBeFalse();
  }
  const { receipt } = pickup.scope;
  for (const change of [{ selectionId: "" }, { selectionId: scope.caller.selectionId }, { pid: 43 }, { procStart: "later" }, { common: "/other" }, { ref: { source: LOCAL_CODEX, id: "caller" } }]) {
    const prior = { ...pickup.scope, receipt: { ...receipt, ...change } };
    expect(validClaudeHandoff(scope, { ...decision, stageB: { ...stageB, pickup: { ...pickup, scope: prior } } })).toBeFalse();
  }
  for (const change of [{ approved: false }, { unanswered: true }, { scope: { ...pickup.scope, packDigest: "" } },
    { scope: { ...pickup.scope, request: "resume checkout 2" } }]) {
    expect(validClaudeHandoff(scope, { ...decision, stageB: { ...stageB, pickup: { ...pickup, ...change } } })).toBeFalse();
  }
});

test("Claude approval cannot follow a different checkout, destination, receipt, history or final note", () => {
  const { scope, decision } = fixture();
  const { destination, receipt, history } = scope;
  for (const change of [
    { caller: { ...scope.caller, gitDir: "/other" } }, { selectionId: "other" }, { generation: "other" },
    { request: "handoff checkout 3" }, { receipt: { ...receipt, nonce: "other" } }, { note: "different" }, { path: "other" },
    { history: { ...history, commits: [] } }, { history: { ...history, main: "other" } }, { history: { ...history, board: null } },
    { destination: { ...destination, docs: "other" } }, { destination: { ...destination, branch: "other" } },
    { destination: { ...destination, originKey: "other" } }, { destination: { ...destination, endRegistration: false } },
  ]) expect(validClaudeHandoff(scope, { ...decision, scope: { ...scope, ...change } })).toBeFalse();
});

test("a resume context, implicit phase or raw approval flag cannot initiate a Claude handoff", async () => {
  const { scope: { caller: { cwd }, request, generation, receipt } } = fixture();
  let reads = 0;
  const refuse = async () => { reads++; throw Error("unexpected read"); };
  const authority: ClaudeHandoffAuthority = { read: refuse, authorize: refuse };
  const input = { action: "handoff", cwd, generation, request, receipt } as const;
  for (const change of [{ request: "resume checkout 4" }, { request: "handoff checkout" }, { request: request + " --confirmed" },
    { approved: true }, { generation: "" }, { publish: true }, { note: "other" }]) {
    const result = await runClaudePairedHandoff({ ...input, ...change }, authority);
    expect(result.ok).toBeFalse();
    expect((await runActiveClaudeHandoff({ ...input, ...change }, { authorize: refuse })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});
