import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeClaimRecord } from "../claims/document";
import { acquireClaimLock, changeIfUnchanged, sweepLeftovers } from "../claims/atomic-file";
import { takeClaim } from "../claims/store";
import { claim } from "./factories";
import { manageClaim, type ManagedClaimDeps } from "../claims/managed";
import { planClaim, type TakeContext } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { joinRemoteClaims } from "../claims/remote-joins";
import { gitAt } from "../core/git";
import { claimDeps, claimPath, holder, observations, preview, releaseOf, take, target } from "./claims-managed-fixture";
import { claimDocument, claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub, strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const other = { ...claimant, source: otherCodexSource };
const actor: TakeContext = {
  holder, own: claimant, workspace: "/repo", now: "now", snapshot: {
    sessions: [runtimeSession()],
    coverage: [codexSource, otherCodexSource, claudeSource].map((source) => ({ source, state: "complete" })),
  },
};
const sha = "a".repeat(40);
const originKey = "b".repeat(64);
const base = claimDocument();
const document = { ...base, record: { ...base.record, claimGeneration: "one", holder } };
const remote = { document, holder, sha };
const local = { ...base, record: { ...document.record, originClaimSha: sha, originKey } };
const pair = { local, remote, originKey };
const release = releaseOf(pair);

test("the original session cannot recover or reuse a reservation on a different branch", () => {
  const switched = { ...actor, branch: "another" };
  for (const evidence of [pair, { originKey, remote }]) {
    expect(planClaim(evidence, take, switched)).toEqual({ ok: false, reason: "reservation branch changed" });
    expect(planClaim(evidence, { ...target, action: "takeover", expected: evidence }, switched).ok).toBeFalse();
  }
  expect(planClaim({ originKey, remote }, take, actor)).toMatchObject({ ok: true, value: { kind: "recovered" } });
});

test("release, mirror and automatic stale takeover require the same holder, pin and generation", () => {
  const next = { ...actor, own: other, snapshot: { ...actor.snapshot, sessions: [runtimeSession(other)] } };
  expect(planClaim(pair, release, actor)).toEqual({ ok: true, value: { kind: "released" } });
  expect(planClaim(pair, take, next).ok).toBe(true);
  for (const change of [{ claimGeneration: "" }, { claimGeneration: null }, { claimGeneration: "two" },
    { originClaimSha: undefined }, { originClaimSha: "f".repeat(40) }]) {
    const changed = { ...local, record: { ...local.record, ...change } };
    const stale = { ...pair, local: changed };
    expect(planClaim(stale, release, actor).ok).toBe(false);
    expect(planClaim(stale, take, next).ok).toBe(false);
    expect(planClaim(stale, take, actor).ok).toBe(false);
    const rows = joinRemoteClaims([{ document: changed, status: "closed" }], { ok: true, value: [remote] }, holder);
    expect(rows.ok && rows.value.remote).toHaveLength(1);
  }
  expect(planClaim({ local, originKey }, release, actor).ok).toBe(false);
  expect(planClaim({ local }, release, actor).ok).toBe(false);
  expect(planClaim({ ...pair, originKey: "other" }, release, actor).ok).toBe(false);
});

test("equal IDs across runtimes, source keys, users and hosts grant no local authority", () => {
  for (const overrides of [{ own: other }, { own: { ...claimant, source: claudeSource } },
    { holder: { ...holder, user: "Casey" } }, { holder: { ...holder, host: "desktop" } }]) {
    const namesake = { ...actor, ...overrides };
    expect(planClaim(pair, take, namesake).ok).toBe(false);
    expect(planClaim(pair, release, namesake)).toEqual({ ok: true, value: { kind: "unheld" } });
    expect(planClaim({ originKey, remote }, take, namesake).ok).toBe(false);
  }
});

test("explicit takeover keeps raw extensions, separates local and remote history and flattens prior generations", () => {
  const prior = { source: claudeSource, id: "earlier", extension: 12 };
  const oldRef = { ...claimant, source: { ...codexSource, revision: 4 }, tag: "old", holder: "extension" };
  const oldHolder = { ...holder, comment: "display" };
  const old = { ...document.record, holder: oldHolder, ref: oldRef, takenFrom: prior, sessionId: claimant.id };
  const expected = {
    originKey, local: { ...local, record: { ...local.record, privateNote: "private" } },
    remote: { ...remote, document: { ...document, record: { ...old, remoteOnly: true } } },
  };
  const plan = planClaim(expected, { ...target, action: "takeover", expected }, { ...actor, own: other });
  if (!plan.ok || plan.value.kind !== "taken") throw Error("expected takeover");
  const { local: stored, remote: published } = plan.value;
  expect(stored.privateNote).toBe("private");
  expect(stored.remoteOnly).toBeUndefined();
  expect(published.privateNote).toBeUndefined();
  expect(published.sessionId).toBeUndefined();
  expect(published.holder).toEqual(holder);
  expect(published.ref).toEqual(other);
  expect(published).toMatchObject({ remoteOnly: true, takeoverHistory: [prior], takenFrom: { ref: oldRef, holder: oldHolder } });
  expect(stored.claimGeneration).toBe(published.claimGeneration);
  expect(decodeClaimRecord(published)).toMatchObject({ ok: true, value: { claim: { takenFrom: claimant } } });
});

test("origin requires a single identical destination, including every push URL", () => {
  for (const [fetch, push] of [["a", "b"], ["a", "a\nb"], ["a\nb", "a\nb"], ["", ""], ["a", "a\n\n"]]) {
    const runner = strictRunner([
      [["git", "remote"], { stdout: "origin" }],
      [["git", "remote", "get-url", "--all", "origin"], { stdout: fetch }],
      [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: push }],
    ]);
    expect(claimOriginKey(gitAt("/repo", runner)).ok).toBe(false);
  }
});

test("origin keys preserve network transports and refuse ambiguous local URLs without disclosing credentials", () => {
  const key = (url: string) => claimOriginKey(gitAt("/repo", strictRunner([
    [["git", "remote"], { stdout: "origin" }],
    [["git", "remote", "get-url", "--all", "origin"], { stdout: url }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: url }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
  ])));
  for (const url of ["https://example.org/project.git", "git@example.org:project.git", "ssh://git@example.org/project.git"]) {
    expect(key(url)).toMatchObject({ ok: true, value: expect.stringMatching(/^[a-f0-9]{64}$/) });
  }
  for (const url of ["file:../origin.git", "file://user:secret@example.org/origin.git", "~/origin.git", "helper::secret",
    "https://user:secret@example.org/project.git", "https://example.org/project.git?token=secret", "helper://secret"]) {
    const result = key(url);
    expect(result.ok).toBeFalse();
    expect(JSON.stringify(result)).not.toContain("secret");
  }
});

let tree: Tree;
let dir: string;
let file: string;
let deps: ManagedClaimDeps;
beforeEach(() => {
  tree = createTree("managed-claims-");
  dir = tree.root;
  file = join(dir, claimPath);
  const runner = gitStub({ commonDir: join(dir, ".git"), answers: [[["git", "remote"], { stdout: "" }]] });
  deps = claimDeps(dir, runner, false);
});
afterEach(() => tree.cleanup());

test("age sweeping and legacy create cannot steal a managed token; old owners cannot remove a replacement", () => {
  const dir = join(tree.root, "claims");
  mkdirSync(dir);
  const file = join(dir, "alpha#1.json");
  const lock = acquireClaimLock(file);
  if (!lock) throw Error("missing lock");
  sweepLeftovers(dir, new Date(Date.now() + 120_000));
  expect(lock.current()).toBe(true);
  expect(takeClaim(dir, claim(target), () => true).kind).toBe("held");
  expect(lock.change("original")).toBe(true);
  expect(changeIfUnchanged(file, "original")).toBe(false);
  writeFileSync(file + ".lock", "successor");
  expect(lock.change()).toBe(false);
  lock.release();
  expect(readFileSync(file + ".lock", "utf8")).toBe("successor");
  expect(readFileSync(file, "utf8")).toBe("original");
});

test("local claims compare the preview, reject stale takeover and preserve displaced holders", async () => {
  expect(await manageClaim(dir, take, deps)).toEqual({ ok: true, value: "taken" });
  expect(await manageClaim(dir, take, deps)).toEqual({ ok: true, value: "already-yours" });
  const read = await deps.read();
  if (!read.ok) throw Error(read.reason);
  const expected = { local: read.value.documents[0] };
  const request = { ...target, action: "takeover", expected } as const;
  const next = claimDeps(dir, deps.runner, false, other);
  expect(await manageClaim(dir, request, next)).toEqual({ ok: true, value: "taken" });
  const bytes = readFileSync(file, "utf8");
  expect((await manageClaim(dir, request, deps)).ok).toBe(false);
  expect(await manageClaim(dir, release, deps)).toEqual({ ok: true, value: "unheld" });
  expect(readFileSync(file, "utf8")).toBe(bytes);
  expect(await manageClaim(dir, releaseOf(await preview(dir, next)), next)).toEqual({ ok: true, value: "released" });
  expect(existsSync(file)).toBe(false);
  expect((await manageClaim(dir, take, deps)).ok).toBe(true);
  expect((await manageClaim(dir, releaseOf(expected), deps)).ok).toBe(false);
  expect(existsSync(file)).toBe(true);
});

test("missing identity, coverage, phase, lease or trustworthy local storage blocks a take", async () => {
  for (const phase of ["../1", "phase-1", "pr-XYZ", "2"]) expect((await manageClaim(dir, { ...take, phase }, deps)).ok).toBe(false);
  const snapshot = observations(dir).snapshot;
  for (const candidate of [{ ...snapshot, coverage: [] }, { ...snapshot, sessions: [] },
    { ...snapshot, sessions: [runtimeSession(other)] }]) {
    const read = async () => ({ ok: true as const, value: { ...observations(dir), snapshot: candidate } });
    expect((await manageClaim(dir, take, { ...deps, read })).ok).toBe(false);
  }
  let calls = 0;
  const verifyLease = () => ++calls === 1 ? { ok: true as const, value: true as const } : { ok: false as const, reason: "lost" };
  expect(await manageClaim(dir, take, { ...deps, verifyLease })).toEqual({ ok: false, reason: "lost" });
  mkdirSync(join(dir, ".git"));
  symlinkSync(dir, join(dir, ".git", "spec-board"));
  expect((await manageClaim(dir, take, deps)).ok).toBe(false);
  expect(existsSync(file)).toBe(false);
});

test("unknown schema or late extension edits survive release byte for byte", async () => {
  expect((await manageClaim(dir, take, deps)).ok).toBe(true);
  const read = await deps.read();
  if (!read.ok) throw Error(read.reason);
  const release = releaseOf(await preview(dir, deps));
  for (const extra of [{ future: 12 }, { schemaVersion: 3 }]) {
    const changed = JSON.stringify({ ...read.value.documents[0]?.record, ...extra });
    writeFileSync(file, changed);
    expect((await manageClaim(dir, release, { ...deps, read: async () => read })).ok).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(changed);
  }
  expect((await manageClaim(dir, take, deps)).ok).toBe(false);
});
