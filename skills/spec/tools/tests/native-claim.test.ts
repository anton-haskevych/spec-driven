import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { approvedNativeClaim, runNativeClaim, type NativeClaim, type NativeClaimApproval } from "../runtime/codex/native-claim";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { claimDocument } from "./runtime-claim-factories";

const target = { spec: "checkout", phase: "2d" };
const take = { ...target, action: "take" } as const;

function approval(): NativeClaimApproval {
  return {
    runtime: "codex", own: { source: LOCAL_CODEX, id: "initiator" }, holder: { user: "owner", host: "here" },
    cwd: "/repo", common: "/repo/.git", originKey: "1".repeat(64), claudeRoot: "/claude", codexRoot: "/codex",
    revision: "sha256:" + "f".repeat(64), executionPath: "/codex/skills/spec-execute/SKILL.md",
    selectionId: "turn", binding: "a".repeat(64), operation: { ...take, generation: "generation" },
  };
}

test("only the exact native scope is approved, including the same turn's input and qualified caller", async () => {
  const scope = approval();
  const { operation, own } = scope;
  const changes: Partial<NativeClaimApproval>[] = [
    { own: { ...own, source: CLAUDE_CODE_SOURCE } }, { own: { ...own, id: "another" } },
    { holder: { ...scope.holder, host: "elsewhere" } }, { holder: { ...scope.holder, user: "another" } },
    { cwd: "/linked" }, { common: "/other/.git" }, { originKey: "2".repeat(64) },
    { executionPath: "/codex/skills/spec/SKILL.md" }, { selectionId: "next" }, { binding: "b".repeat(64) },
    { revision: "sha256:" + "0".repeat(64) }, { codexRoot: "/old" }, { claudeRoot: "/old" },
    { operation: { ...operation, spec: "other" } }, { operation: { ...operation, phase: "2" } },
    { operation: { ...operation, generation: "replacement" } },
    { operation: { ...target, generation: operation.generation, action: "preview", for: "release" } },
  ];
  for (const patch of changes) {
    expect(await approvedNativeClaim(scope, async () => ({ ok: true, value: { ...approval(), ...patch } })), JSON.stringify(patch)).toBeFalse();
  }
  expect(await approvedNativeClaim(scope, async () => ({ ok: false, reason: "decline" }))).toBeFalse();
  expect(await approvedNativeClaim(scope, async () => ({ ok: true, value: approval() }))).toBeTrue();
});

test("approval cannot mutate the release target or omit raw claim evidence", async () => {
  const scope = approval();
  const local = claimDocument({ ...target, ref: scope.own });
  const remote = { document: structuredClone(local), holder: scope.holder, sha: "1".repeat(40) };
  const expected = { local, remote, originKey: scope.originKey };
  scope.operation = { ...target, action: "release", expected, generation: "generation" };
  const original = structuredClone(scope);
  expect(await approvedNativeClaim(scope, async proposed => {
    proposed.operation.phase = "3";
    return { ok: true, value: original };
  })).toBeFalse();
  expect(scope).toEqual(original);
  expect(await approvedNativeClaim(scope, async proposed => {
    const op = proposed.operation;
    if (op.action !== "release" || !op.expected.local) throw Error("missing preview");
    op.expected.local.record = { ...op.expected.local.record, extension: null };
    return { ok: true, value: proposed };
  })).toBeFalse();
  expect(scope).toEqual(original);
});

test("reject extra selection evidence, malformed targets and unsupported operations before host discovery", async () => {
  const invalid: object[] = [
    { action: "activate", restarted: true }, { action: "rollback" }, { action: "takeover", expected: {} },
    { action: "preview", for: "takeover" }, { action: "preview" }, { action: "release" }, { action: "release", expected: {} },
    { spec: "../other" }, { phase: "Phase 2d" }, { phase: "2d " }, { phase: 2 }, { spec: null },
    { expectedOwn: approval().own }, { holder: approval().holder }, { cwd: "/other" }, { id: "forged" },
    { generation: "supplied" }, { selectionId: "stale" }, { executionPath: "/spec" }, { read: "fake" },
  ];
  for (const patch of invalid) {
    const request: NativeClaim = Object.assign({ ...take }, patch);
    const result = await runNativeClaim(request, async () => { throw Error("unexpected approval"); });
    expect(result, JSON.stringify(patch)).toEqual({ ok: false, reason: expect.stringContaining("Exact approval") });
  }
});
