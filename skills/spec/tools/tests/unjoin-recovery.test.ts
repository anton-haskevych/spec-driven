import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { isoTimestamp } from "../core/schedule";
import { restoreProgress, unjoinStamp } from "../plan/phase-writer";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { stampSession } from "../sessions/stamp";
import { viewOf } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc } from "./record-factories";
import { createTree, JOINED_STUB } from "./tree";
import { claimant } from "./runtime-claim-factories";

const facts = { ref: claimant, host: "host", who: "Author", branch: "main", tree: "work" };
const spec = "alpha";
const planVersion = 2;
const now = new Date("2026-12-12T12:00:00Z");
const pin = { spec, planVersion, facts, now };
const card = { "cards/c96.json": cardDoc(), [META_PATH]: { layout: RECORD_LAYOUT } };
const docs = { ...card, ...joinedDocs(spec, [phaseDoc()], { layout: RECORD_LAYOUT, planVersion }) };
const before = viewOf(docs);
const path = sessionDocPath(claimant);
const [stamp] = stampSession(before, facts, now, { spec });
if (stamp?.op !== "replace") throw Error("missing fixture stamp");
const removed = viewOf({ ...card, [path]: stamp.doc });

test("the original standalone unjoin stamp supplies an exact deletion version", () => {
  expect(unjoinStamp(before, removed, pin)).toEqual({ path, version: removed.version(path)! });
});

test("changed actor, version, time or extended stamp cannot authorize cleanup", () => {
  for (const change of [{ host: "other" }, { who: "other" }, { branch: "other" }, { tree: "other" }]) {
    expect(unjoinStamp(before, removed, { ...pin, facts: { ...facts, ...change } })).toBeUndefined();
  }
  expect(unjoinStamp(before, removed, { ...pin, planVersion: 1 })).toBeUndefined();
  const doc = { ...facts, mode: "execute", lastWriteAt: isoTimestamp(now), spec, planVersion };
  for (const change of [{ extra: true }, { planVersion: 3 }, { lastWriteAt: "2030-01-01T12:00:00Z" }]) {
    expect(unjoinStamp(before, viewOf({ ...card, [path]: { ...doc, ...change } }), pin)).toBeUndefined();
  }
});

test("pre-existing registrations, future layouts and a missing stamp stay protected", () => {
  expect(unjoinStamp(viewOf({ ...docs, [path]: stamp.doc }), removed, pin)).toBeUndefined();
  expect(unjoinStamp(viewOf({ ...docs, [META_PATH]: { layout: RECORD_LAYOUT + 1 } }), removed, pin)).toBeUndefined();
  expect(unjoinStamp(before, viewOf(card), pin)).toBeUndefined();
});

test("restoring progress compares the approved file and never substitutes another task", () => {
  const tree = createTree();
  try {
    const after = "- [x] Selected\n";
    const before = JOINED_STUB + after;
    const file = tree.write("progress.md", before);
    expect(restoreProgress({ file, before, after: "- [x] Changed\n" })).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(before);
    tree.write("progress.md", before + "new work\n");
    expect(restoreProgress({ file, before, after })).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(before + "new work\n");
    tree.write("progress.md", before);
    expect(restoreProgress({ file, before, after })).toBeTrue();
    expect(readFileSync(file, "utf8")).toBe(after);
    expect(restoreProgress({ file, before, after })).toBeFalse();
  } finally { tree.cleanup(); }
});

test("a pre-existing atomic write scratch file is preserved", () => {
  const tree = createTree();
  try {
    const after = "existing work\n";
    const before = JOINED_STUB + after;
    const file = tree.write("progress.md", before);
    const scratch = tree.write("progress.md." + process.pid, "mine");
    expect(restoreProgress({ file, before, after })).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readFileSync(scratch, "utf8")).toBe("mine");
  } finally { tree.cleanup(); }
});
