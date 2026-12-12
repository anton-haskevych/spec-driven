import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OwnershipDeps } from "../commands/managed-ownership";
import type { Pickup, PickupConfirmation } from "../commands/managed-pickup";
import { questionDocPath, specDocPath } from "../plan/kinds";
import { outboxDir, queueIntent } from "../record/outbox";
import { runManagedEntry } from "../runtime/codex/managed-entry";
import { rememberEntry, validOperation } from "../runtime/codex/managed-entry-intent";
import { pickupSource } from "../runtime/codex/native-execute-entry";
import { holder } from "./claims-managed-fixture";
import { fakeCheckout } from "./command-deps";
import { viewOf } from "./fake-record";
import { executeOrigin } from "./native-execute-fixture";
import { joinedDocs, phaseDoc, questionDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const target = { spec: "alpha", phase: "1", docs: "main", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const common = { shared: true, generation: crypto.randomUUID(), target } as const;
const orient = { ...common, action: "resume" } as const;
const execute = { ...common, action: "execute" } as const;
const ready: Pickup = { kind: "ready", title: "Work", note: "continue", pointer: "phase-1.md", mode: "resume", entry: "# Phase 1" };
let tree: Tree;
let deps: OwnershipDeps;
let confirmation: PickupConfirmation;

beforeEach(() => {
  tree = createTree("entry-");
  const { runner } = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: executeOrigin });
  deps = {
    runner, own: claimant, holder, verifyWriter: (verify) => verify(),
    now: () => new Date().toISOString(), read: () => { throw Error("unexpected native discovery"); },
  };
  confirmation = {
    ...target, originKey: "origin", cwd: tree.root, own: claimant, holder, main: "b".repeat(40), recordHead: null, plan: "files",
  };
});
afterEach(() => tree.cleanup());

test("explicit shared entry verifies the generation and package pair before native discovery", async () => {
  const request = { runtime: "codex", cwd: tree.root, claudeRoot: tree.root, codexRoot: tree.root, revision: "stale" } as const;
  expect(await runManagedEntry({ ...request, operation: { ...execute, generation: "" } }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("generation") });
  expect(await runManagedEntry({ ...request, operation: orient }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("installed paths") });
});

test("a bound orientation turn must match the durable intent on confirmation", async () => {
  const orientation = { kind: "orientation", title: "A", note: "A", confirmation } as const;
  const confirm = { ...common, action: "confirm", confirmed: true, confirmation } as const;
  expect(validOperation({ ...orient, orientationTurn: " " })).toBeFalse();
  expect(validOperation({ ...execute, orientationTurn: "first" })).toBeFalse();
  expect((await rememberEntry(tree.root, { ...orient, orientationTurn: "first" }, orientation, deps)).ok).toBeTrue();
  expect((await rememberEntry(tree.root, confirm, ready, deps)).ok).toBeFalse();
  expect((await rememberEntry(tree.root, { ...confirm, orientationTurn: "second" }, ready, deps)).ok).toBeFalse();
  expect((await rememberEntry(tree.root, { ...confirm, orientationTurn: "first" }, ready, deps)).ok).toBeTrue();
});

test("sync required preserves resume intent across restarts without granting permission to edit", async () => {
  const cwd = tree.root;
  const sync = await rememberEntry(cwd, orient, { kind: "orientation", title: "A", note: "A", syncRequired: "Sync" }, deps);
  if (!sync.ok) throw Error(sync.reason);
  const confirm = { ...common, action: "confirm", confirmed: true, confirmation } as const;
  expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeFalse();
  const moved = { ...execute, target: { ...target, head: "d".repeat(40) } };
  expect((await rememberEntry(cwd, moved, ready, deps)).ok).toBeFalse();
  const orientation = { kind: "orientation", title: "A", note: "A", confirmation } as const;
  expect((await rememberEntry(cwd, orient, orientation, deps)).ok).toBeTrue();
  expect((await rememberEntry(cwd, { ...confirm, generation: "different" }, ready, deps)).ok).toBeFalse();
  expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeTrue();
  expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeFalse();
  expect((await rememberEntry(cwd, orient, orientation, deps)).ok).toBeFalse();
});

test("direct execution preserves a joined task gate and binds its actual source without creating a confirmation", async () => {
  const board = joinedDocs("alpha", [phaseDoc()]);
  const pending = { ...board, [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#1:1.1" }) };
  const start = { ...ready, mode: "execute" } as const;
  const tip = { kind: "at", sha: "d".repeat(40) } as const;
  for (const docs of [pending, { [specDocPath("alpha")]: { invalid: true } }]) {
    expect((await rememberEntry(tree.root, execute, start, deps, viewOf(docs, tip))).ok).toBeFalse();
  }
  const direct = await rememberEntry(tree.root, execute, start, deps, viewOf(board, tip));
  if (!direct.ok) throw Error(direct.reason);
  const saved = JSON.parse(direct.value.text);
  expect(pickupSource(saved)).toEqual({ plan: { kind: "joined", recordHead: tip.sha }, originKey: expect.any(String) });
  expect(pickupSource({ ...saved, resume: confirmation })).toBeUndefined();
  expect(pickupSource({ ...saved, orientationTurn: "orientation" })).toBeUndefined();
  expect(pickupSource({ ...saved, execute: { ...saved.execute, recordHead: "unknown" } })).toBeUndefined();
});

test("interrupted entries fence only the matching caller and phase, preserving malformed evidence", async () => {
  const cwd = tree.root;
  const start = { ...ready, mode: "execute" } as const;
  const first = await rememberEntry(cwd, execute, start, deps);
  if (!first.ok) throw Error(first.reason);
  expect((await rememberEntry(cwd, execute, start, deps)).ok).toBeFalse();
  const second = { ...execute, target: { ...target, phase: "2" } };
  expect((await rememberEntry(cwd, second, start, deps)).ok).toBeTrue();
  const peer = { ...deps, own: { ...claimant, source: claudeSource } };
  const fresh = { ...execute, target: { ...target, fresh: true } } as const;
  expect((await rememberEntry(cwd, fresh, start, peer)).ok).toBeFalse();
  expect((await rememberEntry(cwd, execute, start, peer)).ok).toBeTrue();
  writeFileSync(first.value.file, "broken");
  expect((await rememberEntry(cwd, execute, start, deps)).ok).toBeFalse();
  expect(readFileSync(first.value.file, "utf8")).toBe("broken");
});

test("unreadable pending work preserves the confirmed orientation, unrelated work permits the same confirmation", async () => {
  const cwd = tree.root;
  const orientation = { kind: "orientation", title: "A", note: "A", confirmation } as const;
  const saved = await rememberEntry(cwd, orient, orientation, deps);
  if (!saved.ok) throw Error(saved.reason);
  const outbox = outboxDir(join(cwd, ".git"));
  const n = queueIntent(outbox, { session: "earlier", command: "field", args: { spec: "beta" } }, new Date());
  const path = join(outbox, n + ".json");
  const other = readFileSync(path, "utf8");
  writeFileSync(path, "broken");
  const confirm = { ...common, action: "confirm", confirmed: true, confirmation } as const;
  expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeFalse();
  expect(readFileSync(path, "utf8")).toBe("broken");
  expect(readFileSync(saved.value.file, "utf8")).toBe(saved.value.text);
  writeFileSync(path, other);
  expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeTrue();
});
