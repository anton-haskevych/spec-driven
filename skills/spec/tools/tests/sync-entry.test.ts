import { expect, test } from "bun:test";
import { join } from "node:path";
import type { OwnershipDeps } from "../commands/managed-ownership";
import type { ManagedEntryRequest } from "../runtime/codex/managed-entry";
import { rememberEntry } from "../runtime/codex/managed-entry-intent";
import { runSyncEntry } from "../runtime/codex/sync-entry";
import { beginSync, finishSync } from "../runtime/codex/sync-entry-intent";
import { holder } from "./claims-managed-fixture";
import { fakeCheckout } from "./command-deps";
import { claimDocument, claimant } from "./runtime-claim-factories";
import { createTree } from "./tree";

const target = { spec: "alpha", phase: "1", docs: "main", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const operation = { shared: true, generation: crypto.randomUUID(), target, action: "resume" } as const;
const request: ManagedEntryRequest = {
  runtime: "codex", cwd: "/repo", claudeRoot: "/missing", codexRoot: "/missing", revision: "wrong", operation,
};
const orientation = { kind: "orientation", title: "Phase", note: "next", pack: "stop", syncRequired: "sync" } as const;

test("a failed entry keeps its claim evidence and an unbound orientation grants no sync", async () => {
  const partialClaim = { local: claimDocument() };
  const failed = { ok: false, reason: "claim uncertain", partialClaim } as const;
  expect(await runSyncEntry(request, failed)).toEqual(failed);
  expect(await runSyncEntry(request, { ok: true, value: orientation }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("orientation") });
});

test("an interrupted sync cannot be replayed or become a confirmation, even without a change of head", async () => {
  const tree = createTree("sync-receipt-");
  try {
    const cwd = tree.root;
    const { runner } = fakeCheckout({ commonDir: join(cwd, ".git") });
    const deps: OwnershipDeps = {
      runner, own: claimant, holder, verifyWriter: (verify) => verify(),
      now: () => new Date().toISOString(), read: () => { throw Error("unexpected native discovery"); },
    };
    const confirmation = { ...target, originKey: "origin", cwd, own: claimant, holder,
      main: "b".repeat(40), recordHead: null, plan: "files" } as const;
    const syncPin = { ...confirmation, attempt: crypto.randomUUID() };
    const start = () => rememberEntry(cwd, operation, { ...orientation, syncPin }, deps);
    expect((await start()).ok).toBeTrue();
    const begin = () => beginSync(cwd, operation, syncPin, deps);
    const pending = await begin();
    if (!pending.ok) throw Error(pending.reason);
    expect((await begin()).ok).toBeFalse();
    expect((await start()).ok).toBeFalse();
    expect((await finishSync(cwd, pending.value, target, deps)).ok).toBeTrue();
    expect((await begin()).ok).toBeFalse();
    const ready = { kind: "ready", title: "Work", note: "next", pointer: "phase-1.md", mode: "resume", entry: "# Phase 1" } as const;
    const confirm = { ...operation, action: "confirm", confirmed: true, confirmation } as const;
    expect((await rememberEntry(cwd, confirm, ready, deps)).ok).toBeFalse();
    expect((await rememberEntry(cwd, { ...operation, action: "execute" }, { ...ready, mode: "execute" }, deps)).ok).toBeFalse();
  } finally { tree.cleanup(); }
});
