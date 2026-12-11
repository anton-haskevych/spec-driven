import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createStoredRuntimeClaimListCommand, type RuntimeClaimListDeps } from "../commands/runtime-claim-list";
import { claimRef, type Holder } from "../claims/remote-payload";
import type { StoredSessionClaim } from "../claims/document";
import { claim, phaseState } from "./factories";
import { claimTree } from "./runtime-claim-tree";
import { claimant, claimDocument, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

let repo: ReturnType<typeof claimTree>;
let reads: { remote: number; storage: number; worktrees: number; base: number; sessions: number };
const holder: Holder = { user: "Anton", host: "laptop" };
const desktop: Holder = { ...holder, host: "desktop" };
const sha = "a".repeat(40);

beforeEach(() => {
  repo = claimTree();
  reads = { remote: 0, storage: 0, worktrees: 0, base: 0, sessions: 0 };
});
afterEach(() => repo.cleanup());

function stored(overrides: Partial<StoredSessionClaim> = {}) {
  const document = claimDocument({ workspace: realpathSync(repo.dir), ...overrides });
  const file = join(repo.dir, ".git", "spec-board", "claims", `${document.claim.spec}#${document.claim.phase}.json`);
  mkdirSync(join(repo.dir, ".git", "spec-board", "claims"), { recursive: true });
  const bytes = JSON.stringify(document.record);
  writeFileSync(file, bytes);
  return { file, bytes };
}

function remoteRow(overrides: Partial<StoredSessionClaim> = {}, owner = desktop): string {
  const document = claimDocument({ workspace: "/desktop/repo", ...overrides });
  return `${claimRef(document.claim.spec, document.claim.phase)}\0${sha}\0${JSON.stringify({ ...document.record, holder: owner })}\0\n`;
}

function command(listing: string, overrides: Partial<RuntimeClaimListDeps> = {}) {
  const deps: RuntimeClaimListDeps = {
    runner: { run(argv, options) {
      if (argv.includes("--git-common-dir")) reads.storage++;
      if (argv.includes("worktree")) reads.worktrees++;
      return repo.runner.run(argv, options);
    } },
    now: () => "2026-11-09T12:00:00Z",
    readBaseStates: async () => { reads.base++; return { ok: true, value: new Map() }; },
    readers: [{ source: codexSource, read: async () => { reads.sessions++; return {
      sessions: [runtimeSession(claimant, { continuation: { ...claimant, id: "continuation" } })],
      coverage: [{ source: codexSource, state: "complete" }],
    }; } }],
    remote: { holder, legacySource: () => undefined, read: async () => {
      reads.remote++;
      return { ok: true, value: { remote: "origin", listing } };
    } },
    ...overrides,
  };
  return createStoredRuntimeClaimListCommand(deps);
}

test("opt-in list composes exact mirrors, remote takeovers and unaffected local observations once", async () => {
  const original = [stored(), stored({ phase: "2", ref: { source: otherCodexSource, id: "same" } }),
    stored({ phase: "3", sessionName: "parked worker" })];
  const listing = remoteRow({}, holder) + remoteRow({ phase: "2", ref: { source: claudeSource, id: "same" }, sessionName: "Claude worker" })
    + remoteRow({ phase: "4" }, holder);
  expect(await command(listing).run(repo.dir, ["list"])).toBe([
    `alpha#1  live  session same  ${realpathSync(repo.dir)}`,
    `alpha#3  live  parked worker  ${realpathSync(repo.dir)}`,
    "alpha#2  remote  Anton@desktop (Claude worker)  /desktop/repo",
    "alpha#4  remote  Anton@laptop  /desktop/repo",
  ].join("\n"));
  expect(reads).toEqual({ remote: 1, storage: 1, worktrees: 1, base: 1, sessions: 1 });
  for (const { file, bytes } of original) expect(readFileSync(file, "utf8")).toBe(bytes);
});

test("host, user, runtime, source and parked continuation collisions remain distinct owners", async () => {
  stored();
  for (const listing of [remoteRow(), remoteRow({}, { ...holder, user: "Taras" }),
    remoteRow({ ref: { source: claudeSource, id: "same" } }, holder),
    remoteRow({ ref: { source: otherCodexSource, id: "same" } }, holder),
    remoteRow({ ref: { ...claimant, id: "continuation" } }, holder)]) {
    const output = await command(listing).run(repo.dir, ["list"]);
    expect(output).toContain("alpha#1  remote");
    expect(output).not.toContain("  live  ");
  }
});

test("remote records stay remote despite local absence, unavailable coverage and completed base", async () => {
  stored({ phase: "2", ref: { source: otherCodexSource, id: "same" } });
  stored({ phase: "3", ref: { ...claimant, id: "healthy" } });
  const output = await command(remoteRow(), {
    readers: [{ source: codexSource, read: async () => ({ sessions: [runtimeSession({ ...claimant, id: "healthy" })],
      coverage: [{ source: codexSource, state: "complete" }] }) },
      { source: otherCodexSource, read: async () => { throw new Error("offline"); } }],
    readBaseStates: async () => ({ ok: true, value: new Map([["alpha", {
      spec: { name: "alpha", dir: "/base/alpha" }, hasProgress: true, phases: [phaseState({ id: "1", done: true })],
    }]]) }),
  }).run(repo.dir, ["list"]);
  expect(output).toBe([
    `alpha#2  unknown  session same  ${realpathSync(repo.dir)}`,
    `alpha#3  live  session healthy  ${realpathSync(repo.dir)}`,
    "alpha#1  remote  Anton@desktop  /desktop/repo",
  ].join("\n"));
});

test("per-holder remote legacy binding is explicit and never inherited from the local legacy source", async () => {
  const legacy = { ...claim({ workspace: "/desktop/repo" }), holder: desktop };
  const listing = `${claimRef(legacy.spec, legacy.phase)}\0${sha}\0${JSON.stringify(legacy)}\0`;
  expect(await command(listing, { legacySource: claudeSource }).run(repo.dir, ["list"])).toContain("explicit legacy Claude source");
  expect(await command("", { remote: { holder, legacySource: (owner) => owner.host === "desktop" ? claudeSource : undefined,
    read: async () => ({ ok: true, value: { remote: "origin", listing } }),
  } }).run(repo.dir, ["list"])).toBe("alpha#1  remote  Anton@desktop  /desktop/repo");
});

test("failed or unsupported remote evidence refuses instead of returning healthy local or empty success", async () => {
  const original = stored();
  const read = async () => ({ ok: false as const, reason: "origin offline" });
  expect(await command("", { remote: { holder, legacySource: () => undefined, read } }).run(repo.dir, ["list"]))
    .toBe("claim: origin offline");
  for (const listing of [remoteRow({ phase: "1" }).replace("refs/spec-claims/alpha/1", "refs/spec-claims/beta/1"),
    remoteRow().replace('"schemaVersion":1', '"schemaVersion":99')]) {
    const output = await command(listing).run(repo.dir, ["list"]);
    expect(output).toMatch(/^claim: /);
    expect(output).not.toContain("  live  ");
  }
  expect(readFileSync(original.file, "utf8")).toBe(original.bytes);
});

test("empty remote reads retain locals; no configuration invokes no remote; mutations refuse before every read", async () => {
  stored();
  const local = `alpha#1  live  session same  ${realpathSync(repo.dir)}`;
  expect(await command("").run(repo.dir, ["list"])).toBe(local);
  expect(await command(remoteRow(), { remote: undefined }).run(repo.dir, ["list"])).toBe(local);
  expect(reads.remote).toBe(1);
  const before = { ...reads };
  const configured = command(remoteRow());
  for (const args of [["take", "alpha", "1"], ["release", "alpha"], ["list", "--take-over"]]) {
    expect(await configured.run(repo.dir, args)).toContain("supports only claim list");
  }
  expect(reads).toEqual(before);
});
