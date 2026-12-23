import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { phaseCommand } from "../commands/phase";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { changePlanners } from "../plan/intents";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_LAYOUT } from "../record/layout";
import { legacyClaudeRef } from "../sessions/own";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const spec = "alpha";
const phase = "1";
const path = phaseDocPath(spec, phase);
const actor = { ref: legacyClaudeRef(claimant.id), host: hostname() };
const prior = { ref: claimant, host: "other-machine" };
const handoff = { by: claimant.id, at: "2026-12-11T12:00:00Z", actor: prior, note: "Previous note" };
const joined = phaseDoc({ handoff });
const docs = joinedDocs(spec, [joined], { layout: RECORD_LAYOUT });
const args = { spec, phase, by: actor.ref.id, at: "2026-12-11T12:05:00Z", note: "New note" };
const now = new Date(args.at);
let tree: Tree;

beforeEach(() => { tree = createTree("note-attribution-"); });
afterEach(() => tree.cleanup());

test("a direct Claude note binds its source and machine even with the same native ID", async () => {
  withSettings(tree);
  joinedFiles(tree, [joined]);
  const checkout = fakeCheckout({ commonDir: tree.root });
  seedRecord(checkout.record, docs);
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: actor.ref.id }, now: () => now });
  const file = tree.write("note.md", args.note);
  const result = await phaseCommand(tree.root, ["note", spec, phase, "--file", file], deps);
  expect(result).toContain("hand-off note on the board");
  expect(docOf(checkout.record, path)).toMatchObject({ handoff: { actor, by: args.by, note: args.note } });
});

test("a saved note cannot name a different actor in its arguments", () => {
  expect(changePlanners.note?.({ ...args, actor: prior }, actor)).toBeUndefined();
  expect(changePlanners.note?.(args, actor)).toBeDefined();
});

test("a legacy handoff remains readable while conflicting or unsupported actors invalidate the phase", () => {
  const legacy = { at: args.at, note: args.note, by: args.by };
  expect(readPhaseDoc(phaseDoc({ handoff: legacy })).doc?.handoff).toEqual(legacy);
  for (const invalid of [null, { ...actor, host: "" }, { ...actor, version: 2 }, { ...actor, ref: legacyClaudeRef("other") }]) {
    expect(readPhaseDoc({ ...joined, handoff: { ...legacy, actor: invalid } }).doc).toBeUndefined();
  }
});
