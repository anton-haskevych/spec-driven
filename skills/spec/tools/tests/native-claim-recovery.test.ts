import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { NativeClaimApproval } from "../runtime/codex/native-claim";
import { canStartNativeClaim, completedTakeReceipt, nativeClaimReceipt, recoverNativeClaim,
  runRecoverableNativeClaim } from "../runtime/codex/native-claim-recovery";
import { archivedRelease, releaseArchive } from "../runtime/native-claim-archive";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { claimDocument } from "./runtime-claim-factories";

const target = { spec: "checkout", phase: "2d" };
const take = { ...target, action: "take" } as const;
const head = "1".repeat(40);
const sha = "2".repeat(40);
const originKey = "a".repeat(64);

function fixture() {
  const own = { source: LOCAL_CODEX, id: "caller" };
  const holder = { user: "owner", host: "here" };
  const document = claimDocument({ ...target, ref: own, branch: "feature" });
  document.record = { ...document.record, holder, claimGeneration: "original" };
  const local = { ...document, record: { ...document.record, claimGeneration: "original", originClaimSha: sha, originKey } };
  const remote = { document, holder, sha };
  const expected = { originKey, local, remote };
  const release = { ...target, action: "release", expected } as const;
  const approval: NativeClaimApproval = {
    runtime: "codex", own, holder, originKey, cwd: "/repo", common: "/repo/.git",
    claudeRoot: "/claude", codexRoot: "/codex", revision: "sha256:" + "f".repeat(64),
    executionPath: "/codex/skills/spec-handoff/SKILL.md", selectionId: "turn", binding: "b".repeat(64),
    operation: { ...release, generation: "writer" },
  };
  return { approval, release, expected, bytes: JSON.stringify(local.record) };
}

test("a fresh attempt never implicitly repairs a partial take or retires a displaced mirror", () => {
  const { release, expected } = fixture();
  const { local, remote } = expected;
  expect(canStartNativeClaim(take, { originKey })).toBeTrue();
  expect(canStartNativeClaim(release, structuredClone(expected))).toBeTrue();
  for (const pair of [{}, { originKey, remote }, { originKey, local }, { ...expected, originKey: "other" },
    { ...expected, remote: { ...remote, sha: head } },
    { ...expected, local: { ...local, record: { ...local.record, extension: "changed" } } }]) {
    expect(canStartNativeClaim(take, pair)).toBeFalse();
    expect(canStartNativeClaim(release, pair)).toBeFalse();
  }
  expect(canStartNativeClaim(take, expected)).toBeFalse();
});

test("receipt binds native input, owner, both generations, exact mirror bytes, commit and checkout", () => {
  const { approval, bytes, release } = fixture();
  const saved = nativeClaimReceipt(approval, head, sha, bytes);
  expect(saved).toBe(nativeClaimReceipt(structuredClone(approval), head, sha, bytes));
  expect(saved).not.toContain(approval.binding);
  expect(saved).not.toContain(approval.own.id);
  expect(saved).not.toContain(approval.cwd);
  const replacement = fixture().release;
  replacement.expected.local.record.claimGeneration = "next";
  const changes: Partial<NativeClaimApproval>[] = [
    { own: { ...approval.own, source: CLAUDE_CODE_SOURCE } }, { own: { ...approval.own, id: "other" } },
    { holder: { ...approval.holder, host: "elsewhere" } }, { originKey: "new" }, { common: "/elsewhere" },
    { selectionId: "new" }, { binding: "another" }, { revision: "other" }, { executionPath: "/other" },
    { operation: { ...release, generation: "new" } }, { operation: { ...replacement, generation: "writer" } },
    { operation: { ...take, generation: "writer" } },
  ];
  for (const change of changes) expect(nativeClaimReceipt({ ...approval, ...change }, head, sha, bytes)).not.toBe(saved);
  expect(nativeClaimReceipt(approval, sha, sha, bytes)).not.toBe(saved);
  expect(nativeClaimReceipt(approval, head, head, bytes)).not.toBe(saved);
  expect(nativeClaimReceipt(approval, head, sha, bytes + "\n")).not.toBe(saved);
  expect(nativeClaimReceipt(approval, head, sha)).not.toBe(saved);
});

test("a completed release survives a fresh session only for the original checkout, holder and writer floor", () => {
  const { approval, bytes } = fixture();
  const name = "native-claim-" + "e".repeat(64) + ".json";
  const receipt = nativeClaimReceipt(approval, head, sha, bytes);
  const archive = releaseArchive(approval, name, receipt);
  const resumed = { ...approval, own: { ...approval.own, id: "new" }, selectionId: "restart" };
  expect(archivedRelease(resumed, name, archive)).toBe(receipt);
  expect(archive).not.toContain(approval.cwd);
  expect(archive).not.toContain(approval.own.id);
  for (const change of [
    { cwd: "/linked" }, { common: "/other" }, { originKey: "other" }, { revision: "new" },
    { holder: { ...approval.holder, user: "another" } }, { holder: { ...approval.holder, host: "another" } },
    { operation: { generation: "new" } },
  ]) expect(() => archivedRelease({ ...resumed, ...change }, name, archive)).toThrow();
  expect(() => archivedRelease(resumed, name.replace("eee", "ddd"), archive)).toThrow();
  for (const text of [receipt, archive + "\n", archive.replace(sha, head), "{}"])
    expect(() => archivedRelease(resumed, name, text)).toThrow();
  for (const text of [nativeClaimReceipt(approval, head, sha), receipt + "\n", "{}", archive])
    expect(() => releaseArchive(approval, name, text)).toThrow();
});

test("handoff recognizes only a completed take for the same claim and writer across turns", () => {
  const { approval, release } = fixture();
  const start: NativeClaimApproval = { ...approval, selectionId: "execute", binding: "a".repeat(64),
    executionPath: "/codex/skills/spec-execute/SKILL.md", operation: { ...take, generation: "writer" } };
  const name = "native-claim-" + "c".repeat(64) + ".json";
  const pending = nativeClaimReceipt(start, head, sha);
  const { checksum }: { checksum: string } = JSON.parse(pending);
  const completed = completedTakeReceipt(start, name, sha, checksum);
  expect(completed).not.toBe(pending);
  expect(completed).toBe(completedTakeReceipt(approval, name, sha, checksum));
  expect(completed).not.toContain(start.own.id);
  expect(completed).not.toContain(start.cwd);
  expect(completed).not.toBe(completedTakeReceipt(approval, name + ".copy", sha, checksum));
  expect(completed).not.toBe(completedTakeReceipt(approval, name, head, checksum));
  expect(completed).not.toBe(completedTakeReceipt(approval, name, sha, "d".repeat(64)));
  const changes: Partial<NativeClaimApproval>[] = [
    { originKey: "other" }, { common: "/other" }, { cwd: "/elsewhere" }, { revision: "new" },
    { own: { ...start.own, source: CLAUDE_CODE_SOURCE } }, { holder: { ...start.holder, host: "other" } },
    { operation: { ...release, generation: "new" } }, { operation: { ...release, phase: "3", generation: "writer" } },
  ];
  for (const change of changes) expect(completedTakeReceipt({ ...approval, ...change }, name, sha, checksum)).not.toBe(completed);
});

test("recovery and initial publication reject injected identity and unsupported actions before native reads", async () => {
  for (const run of [runRecoverableNativeClaim, recoverNativeClaim]) {
    for (const patch of [{ action: "activate" }, { action: "preview", for: "release" }, { action: "release" },
      { generation: "stale" }, { own: fixture().approval.own }, { spec: "../other" }, { phase: "2d " }]) {
      let called = false;
      const result = await run(Object.assign({ ...take }, patch), async value => {
        called = true;
        return { ok: true, value };
      });
      expect(result.ok).toBeFalse();
      expect(called).toBeFalse();
    }
  }
});
