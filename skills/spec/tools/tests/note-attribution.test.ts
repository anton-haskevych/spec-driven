import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { basename } from "node:path";
import { phaseCommand } from "../commands/phase";
import type { Env } from "../core/env";
import { isoTimestamp } from "../core/schedule";
import { readPhaseDoc, type PhaseDoc } from "../plan/docs/phase-doc";
import { changePlanners } from "../plan/intents";
import { phaseDocPath, questionDocPath } from "../plan/kinds";
import { legacyClaudeRef } from "../sessions/own";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { phaseDoc, questionDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const spec = "alpha";
const phase = "1";
const path = phaseDocPath(spec, phase);
const actor = { ref: legacyClaudeRef(claimant.id), host: hostname() };
const prior = { ref: claimant, host: "other-machine" };
const handoff = { by: claimant.id, at: "2026-12-11T12:00:00Z", actor: prior, note: "Previous note" };
const joined = phaseDoc({ handoff });
const question = () => questionDoc({ id: "q1", about: `${spec}#${phase}` });
const args = { spec, phase, by: actor.ref.id, at: "2026-12-11T12:05:00Z", note: "New note" };
const now = new Date(args.at);
let tree: Tree;

beforeEach(() => { tree = createTree("note-attribution-"); });
afterEach(() => tree.cleanup());

const CODEX = "019f0c7e-1111-7222-8333-444455556666";
const APPS = [["Claude", { CLAUDE_CODE_SESSION_ID: actor.ref.id }, "claude", actor.ref.id], ["Codex", { CODEX_THREAD_ID: CODEX }, "codex", CODEX]] as const;

for (const [app, env, runtime, id] of APPS) test(`a ${app} session clears nothing, writes, updates another session's note and clears twice`, async () => {
  const checkout = joinedCheckout(tree, [phaseDoc()]), open = question();
  seedRecord(checkout.record, { [questionDocPath(spec, "q1")]: open });
  const say = (who: Env, ...rest: string[]) => phaseCommand(tree.root, ["note", spec, phase, ...rest], phaseDeps({ ...checkout, env: who, now: () => now }));
  const saved = () => (docOf(checkout.record, path) as PhaseDoc).handoff, before = checkout.record.tip;
  await say(env, "--clear");
  expect(checkout.record.tip).toBe(before);
  await say({ CLAUDE_CODE_SESSION_ID: "predecessor" }, "--file", tree.write("first.md", "Previous note"));
  expect(saved()?.by).toBe("predecessor");
  await say(env, "--file", tree.write("note.md", args.note));
  expect(saved()).toEqual({ at: isoTimestamp(now), by: id, note: args.note, actor: { ref: { source: expect.objectContaining({ runtime }), id }, host: hostname() } });
  await say(env, "--clear");
  expect(saved()).toBeUndefined();
  const cleared = checkout.record.tip;
  await say(env, "--clear");
  expect(checkout.record.tip).toBe(cleared);
  expect(docOf(checkout.record, questionDocPath(spec, "q1"))).toEqual(open);
});

test("a tree without a session signs with its folder, and mixed evidence writes nothing", async () => {
  const checkout = joinedCheckout(tree, [phaseDoc()]), file = tree.write("note.md", args.note);
  const say = (env: Env) => phaseCommand(tree.root, ["note", spec, phase, "--file", file], phaseDeps({ ...checkout, env, now: () => now }));
  const before = checkout.record.tip;
  await say({ CLAUDE_CODE_SESSION_ID: "one", CODEX_THREAD_ID: CODEX });
  expect(checkout.record.tip).toBe(before);
  await say({});
  expect((docOf(checkout.record, path) as PhaseDoc).handoff).toEqual({ at: isoTimestamp(now), by: `tree ${basename(tree.root)}`, note: args.note });
});

test("a saved note cannot name a different actor in its arguments", () => {
  expect(changePlanners.note?.({ ...args, actor: prior }, actor)).toBeUndefined();
  expect(changePlanners.note?.({ ...args, by: "other" }, actor)).toBeUndefined();
  expect(changePlanners.note?.(args, actor)).toBeDefined();
});

test("a legacy handoff remains readable while conflicting or unsupported actors invalidate the phase", () => {
  const legacy = { at: args.at, note: args.note, by: args.by };
  expect(readPhaseDoc(phaseDoc({ handoff: legacy })).doc?.handoff).toEqual(legacy);
  for (const invalid of [null, { ...actor, host: "" }, { ...actor, version: 2 }, { ...actor, ref: legacyClaudeRef("other") }]) {
    expect(readPhaseDoc({ ...joined, handoff: { ...legacy, actor: invalid } }).doc).toBeUndefined();
  }
});
