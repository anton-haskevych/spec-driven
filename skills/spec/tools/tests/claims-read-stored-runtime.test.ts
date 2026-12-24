import { gitAt } from "../core/git";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { readStoredRuntimeClaims, type StoredRuntimeClaimDeps } from "../claims/read-stored-runtime";
import { claimRef } from "../claims/remote-payload";
import type { SpecState } from "../core/spec-state";
import { claim, phaseState } from "./factories";
import { claimTree } from "./runtime-claim-tree";
import { claudeSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";

let repo: ReturnType<typeof claimTree>;
beforeEach(() => { repo = claimTree(); });
afterEach(() => {
  forgetClaims(gitAt(repo.dir, repo.runner));
  repo.cleanup();
});

const holder = { user: "Anton", host: "laptop" };
const parked = runtimeSession({ source: claudeSource, id: "busy" });

function deps(overrides: Partial<StoredRuntimeClaimDeps> = {}): StoredRuntimeClaimDeps {
  return { runner: repo.runner, legacySource: claudeSource, readers: [{ source: claudeSource, read: async () => ({
    sessions: [parked], coverage: [{ source: claudeSource, state: "complete" }],
  }) }], now: () => "2026-11-09T12:00:00Z", readBaseStates: async () => ({ ok: true, value: new Map() }), ...overrides };
}

const LIVE = parked.ref.id;
const hold = (phase: string, sessionId = LIVE, workspace = realpathSync(repo.dir)) =>
  holdInHub(gitAt(repo.dir, repo.runner), claim({ phase, sessionId, workspace }));

test("a linked checkout reads shared claims and classifies inactive owners using registered trees and base progress", async () => {
  const tree = repo.linked;
  hold("1");
  hold("2", "ended", realpathSync(tree.dir));
  hold("3", "ended", "/missing");
  hold("4", "ended", "/missing");
  const base = new Map<string, SpecState>([["alpha", { spec: { name: "alpha", dir: "/base/alpha" },
    hasProgress: true, phases: [phaseState({ id: "4", done: true })] }]]);
  const result = await readStoredRuntimeClaims(tree.dir, deps({ readBaseStates: async () => ({ ok: true, value: base }) }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local.map(row => row.status)).toEqual(["live", "closed", "gone", "done"]);
  expect(result.value.local[0]?.document).toBe(result.value.documents[0]);
  expect(result.value.snapshot.sessions[0]).toBe(parked);
  expect(result.value.worktrees.map(({ path }) => path)).toEqual([realpathSync(repo.dir), realpathSync(tree.dir)]);
  expect(result.value.remote).toEqual([]);
});

test("origin decides who has a phase, and this computer's own claim there is no second one", async () => {
  hold("1");
  const read = (record: object) => async () => ({ ok: true as const, value: { remote: "origin", listing: `${claimRef("alpha", "1")}\0${"a".repeat(40)}\0${JSON.stringify(record)}\0` } });
  const on = async (host: string) => {
    const result = await readStoredRuntimeClaims(repo.dir, deps({ remote: { holder, legacySource: () => claudeSource, read: read({ ...claim({ sessionId: LIVE }), holder: { ...holder, host } }) } }));
    if (!result.ok) throw new Error(result.reason);
    return [result.value.local.length, result.value.remote.map(({ status }) => status), result.value.documents.length];
  };
  expect(await on("desktop")).toEqual([0, ["remote"], 1]);
  expect(await on(holder.host)).toEqual([1, [], 1]);
});

test("failed worktree, base, remote or duplicate-source evidence never returns partial claims", async () => {
  hold("1");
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
});

test("a claim names an offline participant even with no configured reader", async () => {
  hold("1");
  const result = await readStoredRuntimeClaims(repo.dir, deps({ readers: [] }));
  if (!result.ok) throw new Error(result.reason);
  expect(result.value.local[0]?.status).toBe("unknown");
  expect(result.value.snapshot.coverage).toMatchObject([{ source: claudeSource, state: "unavailable" }]);
});
