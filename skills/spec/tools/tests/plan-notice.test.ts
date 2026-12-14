import { expect, test } from "bun:test";
import { qualifiedNotice } from "../runtime/codex/managed-entry";
import { runSessionNotice } from "../runtime/codex/session-notice";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDoc, specDoc, task } from "./record-factories";
import { claimant, claudeSource, otherCodexSource } from "./runtime-claim-factories";
import { createTree } from "./tree";

test("returning readers only see changes from their own checkout, origin, session source and joined plan", () => {
  const tree = createTree("plan-notice-");
  try {
    const actor = { own: claimant, cwd: tree.root, originKey: "a".repeat(64) };
    const before = { spec: specDoc(), phases: [phaseDoc()] };
    const after = { spec: specDoc({ planVersion: 2 }), phases: [phaseDoc({ tasks: [task(), task({ id: "1.2" })] })] };
    expect(qualifiedNotice(actor, before, tree.root)).toBeUndefined();
    for (const other of [
      { own: { ...claimant, id: "other" } },
      { own: { ...claimant, source: otherCodexSource } },
      { own: { ...claimant, source: claudeSource } },
      { cwd: tree.root + "/other" },
      { originKey: "b".repeat(64) },
    ]) expect(qualifiedNotice({ ...actor, ...other }, after, tree.root)).toBeUndefined();
    for (const change of [{ name: "other" }, { joinedAt: "2026-11-13T20:00:00Z" }, { joinedFrom: "c".repeat(40) }]) {
      const rejoined = { ...after, spec: { ...after.spec, ...change } };
      expect(qualifiedNotice(actor, rejoined, tree.root)).toBeUndefined();
    }
    expect(qualifiedNotice(actor, after, tree.root)).toContain("v1 → v2");
    expect(qualifiedNotice(actor, after, tree.root)).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("the private notice cannot accept a supplied session, stamp, end, confirmation or tip", async () => {
  let reads = 0;
  const catalog = { source: LOCAL_CODEX, request: async (): Promise<never> => { reads++; throw Error("unexpected catalog read"); } };
  for (const args of [["session", "end", "alpha"], ["session", "stamp", "alpha"], ["session", "notice", "../alpha"],
    ["session", "notice", "alpha", "other"], ["session", "notice", "alpha", "--yes"], ["session", "notice", "alpha", "--tip", "abc"]]) {
    expect((await runSessionNotice(args, catalog)).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});
