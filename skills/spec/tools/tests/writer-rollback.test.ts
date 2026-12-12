import { expect, test } from "bun:test";
import { CLAIM_REFS } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { blobVersion } from "../record/document";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { unchangedWriterOrigin, writerOriginEvidence } from "../runtime/writer-state";
import { sessionDocPath } from "../sessions/session-doc";
import { sessionDoc } from "./record-factories";
import { claimant, claudeSource, codexSource, otherCodexSource } from "./runtime-claim-factories";
import { stubRunner, type CannedRuns } from "./stub-runner";

const transition = {
  rollback: true, projectDir: "/repo", sources: [claudeSource, codexSource], own: claimant, snapshot: { sessions: [], coverage: [] },
};
const tip = "a".repeat(40);
const row = tip + "\t" + RECORD_REF;
const advertised = ["git", "ls-remote", "--refs", "origin", RECORD_REF];
const read = ["git", "--no-replace-objects"];
const legacy = sessionDoc();

function evidence(path: string, doc: unknown, overrides: CannedRuns = []) {
  const text = JSON.stringify(doc);
  const blob = blobVersion(text);
  const runner = stubRunner([
    ...overrides,
    [["git", "ls-remote", "--refs", "origin", CLAIM_REFS + "/*"], {}],
    [advertised, { stdout: row + "\n" }],
    [[...read, "fetch"], {}],
    [[...read, "cat-file", "-t", tip], { stdout: "commit\n" }],
    [[...read, "ls-tree", "-r", "-z", "--full-tree", tip], { stdout: "100644 blob " + blob + "\t" + path + "\0" }],
    [["git", "remote", "get-url", "origin"], { stdout: "fixture\n" }],
    [[...read, "cat-file", "--batch"], { stdout: blob + " blob " + Buffer.byteLength(text) + "\n" + text + "\n" }],
  ]);
  return writerOriginEvidence(gitAt(transition.projectDir, runner), transition);
}

test("only a valid legacy registration at its own path can survive rollback", () => {
  const path = sessionDocPath(legacy.ref);
  expect(evidence(path, { ...legacy, extension: true })).toEqual({ ok: true, value: [row] });
  for (const source of [claudeSource, codexSource, otherCodexSource]) {
    const ref = { id: legacy.ref.id, source };
    expect(evidence(sessionDocPath(ref), sessionDoc({ ref })).ok).toBeFalse();
  }
  for (const value of [null, { ...legacy, version: 2 }, { ...legacy, schemaVersion: 1 }, { ...legacy, host: "" }]) {
    expect(evidence(path, value).ok).toBeFalse();
  }
  expect(evidence(sessionDocPath(claimant), legacy).ok).toBeFalse();
  expect(evidence(META_PATH, { layout: RECORD_LAYOUT + 1 }).ok).toBeFalse();
  expect(evidence(META_PATH, { layout: "unknown" }).ok).toBeFalse();
});

test("missing, malformed or unavailable evidence never falls back to tracking data", () => {
  const path = sessionDocPath(legacy.ref);
  const failures: CannedRuns = [
    [advertised, { code: 128 }],
    [advertised, { stdout: row + "-other\n" }],
    [advertised, { stdout: row + "\n" + row + "\n" }],
    [advertised, { stdout: "bad\t" + RECORD_REF + "\n" }],
    [[...read, "fetch"], { code: 1 }],
    [[...read, "cat-file", "-t"], { stdout: "tree\n" }],
    [[...read, "ls-tree"], { stdout: "120000 blob " + tip + "\t" + path + "\0" }],
    [[...read, "cat-file", "--batch"], { stdout: tip + " missing\n" }],
  ];
  for (const failure of failures) expect(evidence(path, legacy, [failure]).ok).toBeFalse();
  expect(evidence(path, legacy, [[advertised, {}]])).toEqual({ ok: true, value: [] });
});

test("the last advertisement must still match both claims and the origin board", () => {
  const claim = tip + "\t" + CLAIM_REFS + "/alpha/1";
  const check = (stdout: string) => unchangedWriterOrigin(gitAt("/repo", stubRunner([
    [["git", "ls-remote", "--refs", "origin", CLAIM_REFS + "/*", RECORD_REF], { stdout }],
  ])), [claim, row]);
  expect(check(row + "\n" + claim + "\n")).toBeTrue();
  expect(check(row + "\n")).toBeFalse();
  expect(check(claim + "\n")).toBeFalse();
  expect(check(row + "\n" + claim + "\n" + claim + "\n")).toBeFalse();
});
