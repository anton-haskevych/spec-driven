import { expect, test } from "bun:test";
import { runClaudePairedConfirm, validClaudePickup, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import { legacyClaudeRef } from "../sessions/own";
import { LOCAL_CODEX } from "../hooks/codex-scope";

type Scope = Parameters<ClaudePickupAuthority["read"]>[0];
const cwd = "/work";
const request = "resume checkout 4";
const generation = crypto.randomUUID();

function fixture() {
  const own = legacyClaudeRef("caller");
  const assetsAtEntry = { root: "/claude", version: "1.0.0", revision: "sha256:" + "a".repeat(64) };
  const scope: Scope = {
    action: "confirm", request, generation, packDigest: "a".repeat(64),
    receipt: {
      kind: "claude-entry", selectionId: "command", ref: own, pid: 42, procStart: "start",
      cwd, common: "/work/.git", gitDir: "/work/.git", scope: "user", assetsAtEntry,
    },
    codex: { ...assetsAtEntry, root: "/codex", id: "spec-driven@spec-driven-marketplace", enabled: true },
    confirmation: {
      own, cwd, holder: { user: "user", host: "local" }, originKey: "origin", plan: "files", recordHead: null,
      spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", docs: "main",
      head: "b".repeat(40), main: "c".repeat(40),
    },
  };
  const proof = {
    kind: "confirmed-resume", scope: structuredClone(scope), completed: "orientation", turn: "reply",
    approved: true, unanswered: false,
  } as const;
  return { scope, proof };
}

test("only an explicit reply on a distinct native turn can confirm Stage A", () => {
  const { scope, proof } = fixture();
  const resume: Scope = { ...scope, action: "resume" };
  const orientation = { kind: "orientation", scope: resume, turn: "orientation" } as const;
  expect(validClaudePickup(resume, orientation)).toBeTrue();
  expect(validClaudePickup(scope, proof)).toBeTrue();
  expect(validClaudePickup(scope, orientation)).toBeFalse();
  expect(validClaudePickup(resume, proof)).toBeFalse();
  for (const id of ["", " ", "caller", "command", "reply ", "a\nb", "x".repeat(513)]) {
    expect(validClaudePickup(scope, { ...proof, turn: id })).toBeFalse();
    expect(validClaudePickup(scope, { ...proof, completed: id })).toBeFalse();
  }
  for (const change of [{ approved: false }, { unanswered: true }, { completed: proof.turn }, { publish: true }]) {
    expect(validClaudePickup(scope, { ...proof, ...change })).toBeFalse();
  }
});

test("approval is bound to the exact actor, checkout, writer, request and pack", () => {
  const { scope, proof } = fixture();
  for (const change of [
    { packDigest: "b".repeat(64) }, { request: "resume checkout 2" }, { generation: "changed" },
    { receipt: { ...scope.receipt, selectionId: "prior-command" } },
    { receipt: { ...scope.receipt, pid: 43 } }, { codex: { ...scope.codex, root: "/other" } },
  ]) expect(validClaudePickup(scope, { ...proof, scope: { ...scope, ...change } })).toBeFalse();
  for (const change of [
    { phase: "2" }, { head: "d".repeat(40) }, { branch: "feat/other" }, { cwd: "/other" },
    { holder: { host: "other", user: "user" } }, { originKey: "elsewhere" }, { recordHead: "e".repeat(40) },
    { own: { source: LOCAL_CODEX, id: "caller" } },
  ]) expect(validClaudePickup(scope, { ...proof, scope: {
    ...scope, confirmation: { ...scope.confirmation, ...change },
  } })).toBeFalse();
});

test("raw arguments cannot select execution, grant authority or add publication", async () => {
  let reads = 0;
  const host: ClaudePickupAuthority = { async read() { reads++; throw Error("unexpected authority read"); } };
  const input = { action: "confirm", request, cwd, generation } as const;
  for (const change of [
    { request: "execute checkout 4" }, { request: request + " --confirmed" }, { request: "resume checkout" },
    { request: request + "\npush" }, { confirmed: true }, { publish: true }, { turn: "a", approved: true },
    { generation: "" }, { request: "handoff checkout 4" },
  ]) {
    const result = await runClaudePairedConfirm({ ...input, ...change }, host);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("approval");
  }
  expect(reads).toBe(0);
});
