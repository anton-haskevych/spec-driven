import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Reservation } from "../claims/managed";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
import type { VerifyLease } from "../workspaces/coordination";
import { claimDeps, claimPath, releaseOf, take, target } from "./claims-managed-fixture";
import { claimant, claudeSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let dir: string;
let file: string;
let deps: OwnershipDeps;
const release = { ...target, action: "release" } as const;
const takeover = { ...target, action: "takeover" } as const;
const refused = { ok: false, reason: "restart incompatible writer" } as const;

beforeEach(() => {
  tree = createTree("ownership-");
  dir = tree.root;
  file = join(dir, claimPath);
  const runner = gitStub({ commonDir: join(dir, ".git"), answers: [[["git", "remote"], { stdout: "" }]] });
  deps = { ...claimDeps(dir, runner, false), verifyWriter: (verify) => verify() };
});
afterEach(() => tree.cleanup());

async function preview(action: "release" | "takeover"): Promise<Reservation> {
  const result = await previewOwnership(dir, { ...target, action }, deps);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

test("a release or takeover preview cannot clear the same session's new generation", async () => {
  expect(await managedOwnership(dir, take, deps)).toEqual({ ok: true, value: "taken" });
  const expected = await preview("release");
  expect((await preview("takeover")).local).toEqual(expected.local);
  const original = releaseOf(expected);
  expect(await managedOwnership(dir, original, deps)).toEqual({ ok: true, value: "released" });
  expect(await managedOwnership(dir, take, deps)).toEqual({ ok: true, value: "taken" });
  const next = await preview("release");
  expect(next.local?.record.claimGeneration).not.toEqual(expected.local?.record.claimGeneration);
  const bytes = readFileSync(file, "utf8");
  expect((await managedOwnership(dir, original, deps)).ok).toBeFalse();
  expect((await managedOwnership(dir, { ...takeover, expected }, deps)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(bytes);
  expect(await managedOwnership(dir, releaseOf(next), deps)).toEqual({ ok: true, value: "released" });
});

test("a live namesake cannot take or release without the precise takeover preview", async () => {
  expect((await managedOwnership(dir, take, deps)).ok).toBeTrue();
  const own = { ...claimant, source: claudeSource };
  const other = claimDeps(dir, deps.runner, false, own);
  const next: OwnershipDeps = { ...other, verifyWriter: deps.verifyWriter, async read() {
    const inputs = await other.read();
    if (!inputs.ok) return inputs;
    const { snapshot, currentPath } = inputs.value;
    snapshot.sessions = [...snapshot.sessions, runtimeSession(claimant, { cwd: currentPath })];
    return inputs;
  } };
  const result = await previewOwnership(dir, takeover, next);
  if (!result.ok) throw Error(result.reason);
  const bytes = readFileSync(file, "utf8");
  expect((await managedOwnership(dir, take, next)).ok).toBeFalse();
  expect((await managedOwnership(dir, { ...takeover, expected: {} }, next)).ok).toBeFalse();
  expect(await managedOwnership(dir, releaseOf(result.value), next)).toEqual({ ok: true, value: "unheld" });
  expect(readFileSync(file, "utf8")).toBe(bytes);
  expect(await managedOwnership(dir, { ...takeover, expected: result.value }, next)).toEqual({ ok: true, value: "taken" });
  expect((await preview("release")).local?.claim.ref).toEqual(own);
});

test("the invocation's lease covers every refresh and is retired after a single winner", async () => {
  const leases = new Set<VerifyLease>();
  let observations = 0;
  const first = await managedOwnership(dir, take, {
    ...deps, verifyWriter(verify) { leases.add(verify); return verify(); },
    async read() {
      observations++;
      expect((await managedOwnership(dir, take, deps)).ok).toBeFalse();
      expect((await previewOwnership(dir, release, deps)).ok).toBeFalse();
      return deps.read();
    },
  });
  expect(first).toEqual({ ok: true, value: "taken" });
  expect(observations).toBe(2);
  expect(leases.size).toBe(1);
  for (const verify of leases) expect(verify().ok).toBeFalse();
});

test("writer refusal precedes reads and is checked again after a slow refresh", async () => {
  let reads = 0;
  const read = async () => { reads++; return deps.read(); };
  const blocked = { ...deps, read, verifyWriter: () => refused };
  expect(await managedOwnership(dir, take, blocked)).toEqual(refused);
  expect(await previewOwnership(dir, release, blocked)).toEqual(refused);
  expect(reads).toBe(0);
  expect(await managedOwnership(dir, take, {
    ...deps, read, verifyWriter: (verify) => reads === 2 ? refused : verify(),
  })).toEqual(refused);
  expect(existsSync(file)).toBeFalse();
  expect(existsSync(file + ".lock")).toBeFalse();
  expect(await previewOwnership(dir, release, { ...deps, read, verifyWriter: (verify) => reads === 3 ? refused : verify() })).toEqual(refused);
});

test("a replaced workspace token prevents a write even if writer verification returns success", async () => {
  const lease = join(dir, ".git/spec-board/workspace.lock");
  const result = await managedOwnership(dir, take, { ...deps, verifyWriter() {
    writeFileSync(lease, "replacement");
    return { ok: true, value: true };
  } });
  expect(result.ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  expect(readFileSync(lease, "utf8")).toBe("replacement");
});

test("invalid targets, missing claimants and unknown evidence never offer a takeover", async () => {
  for (const phase of ["../1", "2", "1"]) {
    expect((await previewOwnership(dir, { ...takeover, phase }, deps)).ok).toBeFalse();
  }
  expect((await managedOwnership(dir, take, deps)).ok).toBeTrue();
  const noCoverage = { ...deps, async read() {
    const inputs = await deps.read();
    if (inputs.ok) inputs.value.snapshot.coverage = [];
    return inputs;
  } };
  expect((await previewOwnership(dir, takeover, noCoverage)).ok).toBeFalse();
  expect((await previewOwnership(dir, release, noCoverage)).ok).toBeFalse();
});
