import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readStoredRuntimeClaims, type StoredRuntimeClaimDeps } from "../claims/read-stored-runtime";
import { claimRef } from "../claims/remote-payload";
import type { SpecState } from "../core/spec-state";
import { claim, phaseState } from "./factories";
import { claimTree } from "./runtime-claim-tree";
import { claimDocument, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";

let repo: ReturnType<typeof claimTree>;
beforeEach(() => { repo = claimTree(); });
afterEach(() => repo.cleanup());

const holder = { user: "Anton", host: "laptop" };
const parked = runtimeSession(undefined, { continuation: { source: codexSource, id: "continued" } });

function deps(overrides: Partial<StoredRuntimeClaimDeps> = {}): StoredRuntimeClaimDeps {
  return { runner: repo.runner, readers: [{ source: codexSource, read: async () => ({
    sessions: [parked], coverage: [{ source: codexSource, state: "complete" }],
  }) }], now: () => "2026-11-09T12:00:00Z", readBaseStates: async () => ({ ok: true, value: new Map() }), ...overrides };
}

function store(record = claimDocument({ workspace: realpathSync(repo.dir) }).record) {
  const dir = join(repo.dir, ".git", "spec-board", "claims");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `alpha#${record.phase}.json`);
  const bytes = JSON.stringify(record);
  writeFileSync(file, bytes);
  return { record, file, bytes };
}

test("a linked checkout reads shared claims and classifies inactive owners using registered trees and base progress", async () => {
  const original = store();
  const tree = repo.linked;
  const ref = { source: claudeSource, id: "ended" };
  const claude: StoredRuntimeClaimDeps["readers"][number] = { source: claudeSource, read: async () => ({ sessions: [], coverage: [{ source: claudeSource, state: "complete" }] }) };
  store(claimDocument({ ref, phase: "2", workspace: realpathSync(tree.dir) }).record);
  store(claimDocument({ ref, phase: "3", workspace: "/missing" }).record);
  store(claimDocument({ ref, phase: "4", workspace: "/missing" }).record);
  const base = new Map<string, SpecState>([["alpha", { spec: { name: "alpha", dir: "/base/alpha" },
    hasProgress: true, phases: [phaseState({ id: "4", done: true })] }]]);
  const result = await readStoredRuntimeClaims(tree.dir, deps({ readers: [...deps().readers, claude], readBaseStates: async () => ({ ok: true, value: base }) }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local.map(row => row.status)).toEqual(["live", "closed", "gone", "done"]);
  expect(result.value.documents[0]?.record).toEqual(original.record);
  expect(result.value.local[0]?.document).toBe(result.value.documents[0]);
  expect(result.value.snapshot.sessions[0]).toBe(parked);
  expect(result.value.baseStates).toBe(base);
  expect(result.value.worktrees.map(({ path }) => path)).toEqual([realpathSync(repo.dir), realpathSync(tree.dir)]);
  expect(result.value.remote).toEqual([]);
  expect(readFileSync(original.file, "utf8")).toBe(original.bytes);
});

test("stored plan keeps a displaced raw local document separately from the authoritative remote projection", async () => {
  const original = store();
  const remote = { ...claimDocument().record, holder: { ...holder, host: "desktop" }, future: { retained: true } };
  const listing = `${claimRef("alpha", "1")}\0${"a".repeat(40)}\0${JSON.stringify(remote)}\0`;
  const result = await readStoredRuntimeClaims(repo.dir, deps({ remote: { holder, legacySource: () => undefined,
    read: async () => ({ ok: true, value: { remote: "origin", listing } }),
  } }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local).toEqual([]);
  expect(result.value.documents[0]?.record).toEqual(original.record);
  expect(result.value.remote[0]?.document.record).toEqual(remote);
  expect(result.value.remote[0]?.status).toBe("remote");
  expect(readFileSync(original.file, "utf8")).toBe(original.bytes);
});

test("local legacy binding never qualifies a remote holder or borrows a matching Codex ID", async () => {
  const original = store({ ...claim({ sessionId: parked.ref.id }) });
  expect((await readStoredRuntimeClaims(repo.dir, deps())).ok).toBeFalse();
  const record = { ...claim({ phase: "2" }), holder: { ...holder, host: "desktop" } };
  const listing = `${claimRef("alpha", "2")}\0${"a".repeat(40)}\0${JSON.stringify(record)}\0`;
  const read = async () => ({ ok: true as const, value: { remote: "origin", listing } });
  const unbound = deps({ legacySource: claudeSource, remote: { holder, read, legacySource: () => undefined } });
  expect((await readStoredRuntimeClaims(repo.dir, unbound)).ok).toBeFalse();
  const desktop = { runtime: "claude", key: "desktop-home" } as const;
  const result = await readStoredRuntimeClaims(repo.dir, deps({ legacySource: claudeSource,
    remote: { holder, read, legacySource: owner => owner.host === "desktop" ? desktop : undefined },
  }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local).toMatchObject([{ status: "unknown", document: { claim: { ref: { source: claudeSource } } } }]);
  expect(result.value.remote).toMatchObject([{ status: "remote", document: { claim: { ref: { source: desktop } } } }]);
  expect(readFileSync(original.file, "utf8")).toBe(original.bytes);
});

test("failed worktree, base, remote or duplicate-source evidence never returns partial claims", async () => {
  const original = store();
  const runner = gitStub({ commonDir: join(repo.dir, ".git"), answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { code: 1, stderr: "unavailable" }],
  ] });
  expect((await readStoredRuntimeClaims(repo.dir, deps({ runner }))).ok).toBeFalse();
  const failure = { ok: false as const, reason: "base unavailable" };
  expect(await readStoredRuntimeClaims(repo.dir, deps({ readBaseStates: async () => failure }))).toBe(failure);
  const configured = deps();
  expect(await readStoredRuntimeClaims(repo.dir, { ...configured, readers: [...configured.readers, ...configured.readers] }))
    .toEqual({ ok: false, reason: "duplicate execution source configuration" });
  expect(await readStoredRuntimeClaims(repo.dir, deps({ remote: { holder, legacySource: () => undefined,
    read: async () => ({ ok: false, reason: "origin unavailable" }),
  } }))).toEqual({ ok: false, reason: "origin unavailable" });
  expect(readFileSync(original.file, "utf8")).toBe(original.bytes);
});

test("a hidden mirror keeps its remote document and SHA distinct from the local projection", async () => {
  store();
  const record = { ...claimDocument().record, holder, extra: 1 };
  const sha = "b".repeat(40);
  const listing = `${claimRef("alpha", "1")}\0${sha}\0${JSON.stringify(record)}\0`;
  const result = await readStoredRuntimeClaims(repo.dir, deps({ remote: { holder, legacySource: () => undefined,
    read: async () => ({ ok: true, value: { remote: "origin", listing } }),
  } }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local).toHaveLength(1);
  expect(result.value.remote).toEqual([]);
  expect(result.value.remoteDocuments?.[0]).toMatchObject({ sha, document: { record } });
});

test("a claim names an offline participant even with no configured reader", async () => {
  store();
  const result = await readStoredRuntimeClaims(repo.dir, deps({ readers: [] }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local[0]?.status).toBe("unknown");
  expect(result.value.snapshot.coverage).toMatchObject([{ source: codexSource, state: "unavailable" }]);
});
