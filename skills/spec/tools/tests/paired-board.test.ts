import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedBoard, type PairedProgress } from "../runtime/codex/paired-board";
import { claimDocument } from "./runtime-claim-factories";

test("only scoped joined progress can request selection and approval", async () => {
  const calls: string[] = [];
  const expectedOwn = { source: LOCAL_CODEX, id: "own" };
  const input: InstalledSelection = {
    cwd: "/repo", revision: "sha256:" + "a".repeat(64), expectedOwn, executionPath: "/plugin/skills/spec/SKILL.md",
    async read() { calls.push("read"); throw Error("unexpected selection"); },
  };
  const local = claimDocument({ ref: expectedOwn });
  const remote = { document: local, holder: { host: "host", user: "user" }, sha: "b".repeat(40) };
  const note: PairedProgress = {
    action: "note", spec: "alpha", phase: "1", note: "Continue", generation: crypto.randomUUID(),
    phaseVersion: "c".repeat(40), expected: { local, remote, originKey: "origin" },
  };
  const unsupported = structuredClone(note);
  Object.assign(unsupported, { action: "sync" });
  const authorize = async () => { calls.push("approve"); return { ok: true, value: true } as const; };
  for (const operation of [unsupported, { ...note, generation: "" }, { ...note, phaseVersion: "branch" }, { ...note, expected: {} }]) {
    expect(await runPairedBoard(input, operation, authorize)).toEqual({
      ok: false, reason: expect.stringContaining("exact authority"),
    });
  }
  for (const operation of [{ ...note, phase: "2" }, { ...note, spec: "other" },
    { ...note, expected: { ...note.expected, local: claimDocument() } }]) {
    expect((await runPairedBoard(input, operation, authorize)).ok).toBeFalse();
  }
  expect(calls).toBeEmpty();
});
