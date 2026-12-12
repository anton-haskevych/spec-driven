import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { editProof, successEvidence } from "../runtime/codex/entry-success";
import { rememberEntry, successFile } from "../runtime/codex/managed-entry-intent";
import { holder } from "./claims-managed-fixture";
import { fakeCheckout } from "./command-deps";
import { executeOrigin } from "./native-execute-fixture";
import { claimDocument, claimant } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const target = { spec: "alpha", phase: "1", docs: "branch", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const op = { shared: true, generation: crypto.randomUUID(), target, action: "execute" } as const;
const ready = { kind: "ready", title: "Work", note: "continue", pointer: "phase-1.md", mode: "execute", entry: "# Phase 1" } as const;
let tree: Tree;
let deps: OwnershipDeps;

beforeEach(() => {
  tree = createTree("entry-success-");
  const { runner } = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: executeOrigin });
  deps = {
    runner, own: claimant, holder, verifyWriter: (verify) => verify(),
    now: () => new Date().toISOString(), read: () => { throw Error("unexpected native discovery"); },
  };
});
afterEach(() => tree.cleanup());

test("a pending claim cannot regenerate a successful edit receipt", async () => {
  const cwd = tree.root;
  const saved = await rememberEntry(cwd, op, ready, deps);
  if (!saved.ok) throw Error(saved.reason);
  const intent = saved.value;
  const expected = { local: claimDocument({ workspace: cwd }), originKey: "one" };
  const entry = { ...ready, expected, intent, registration: { kind: "skipped", reason: "branch" } } as const;
  const { receipt, local } = successEvidence(cwd, op, entry, deps);
  expect(editProof(cwd, op, receipt, deps)?.current()).toBeFalse();
  expect(existsSync(local.file)).toBeFalse();
  writeFileSync(local.file, local.text);
  const regenerated = successEvidence(cwd, op, entry, deps);
  expect(editProof(cwd, op, regenerated.receipt, deps)?.current()).toBeFalse();
  const proof = editProof(cwd, op, receipt, deps);
  expect(proof?.current()).toBeTrue();
  expect(proof?.matchesClaim(expected)).toBeTrue();
  expect(proof?.matchesClaim({ ...expected, originKey: "two" })).toBeFalse();
  expect(proof?.matchesPickup(ready.pointer, ready.entry, "newer")).toBeFalse();
  expect(readFileSync(intent.file, "utf8")).toBe(intent.text);
});

test("a prior incompatible success record preserves even an orientation awaiting confirmation", async () => {
  const cwd = tree.root;
  const orient = { ...op, action: "resume" } as const;
  const pickup = { kind: "orientation", title: "Work", note: "continue", syncRequired: "sync" } as const;
  const start = await rememberEntry(cwd, orient, pickup, deps);
  if (!start.ok) throw Error(start.reason);
  const path = successFile(start.value.file);
  const prior = '{"schema":99}';
  writeFileSync(path, prior);
  const retry = await rememberEntry(cwd, { ...orient, generation: crypto.randomUUID() }, pickup, deps);
  expect(retry.ok).toBeFalse();
  expect(readFileSync(path, "utf8")).toBe(prior);
  expect(readFileSync(start.value.file, "utf8")).toBe(start.value.text);
});
