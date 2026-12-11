import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createStoredRuntimeClaimListCommand, type RuntimeClaimListDeps } from "../commands/runtime-claim-list";
import type { ClaimDocument } from "../claims/document";
import { phaseState } from "./factories";
import { claimTree } from "./runtime-claim-tree";
import { claimant, claimDocument, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

let repo: ReturnType<typeof claimTree>;
let storage: string;
let reads: { storage: number; worktrees: number; base: number; claude: number; codex: number; offline: number };

beforeEach(() => {
  repo = claimTree();
  storage = join(repo.dir, ".git", "spec-board", "claims");
  reads = { storage: 0, worktrees: 0, base: 0, claude: 0, codex: 0, offline: 0 };
});
afterEach(() => repo.cleanup());

function command(overrides: Partial<RuntimeClaimListDeps> = {}) {
  return createStoredRuntimeClaimListCommand({
    runner: { run(argv, options) {
      if (argv.includes("--git-common-dir")) reads.storage++;
      if (argv.includes("worktree")) reads.worktrees++;
      return repo.runner.run(argv, options);
    } },
    now: () => "2026-11-09T12:00:00Z",
    readBaseStates: async () => { reads.base++; return { ok: true, value: new Map() }; },
    readers: [
      { source: codexSource, read: async () => { reads.codex++; return {
        sessions: [runtimeSession()], coverage: [{ source: codexSource, state: "complete" }],
      }; } },
      { source: claudeSource, read: async () => { reads.claude++; return {
        sessions: [runtimeSession({ source: claudeSource, id: "same" })], coverage: [{ source: claudeSource, state: "complete" }],
      }; } },
      { source: otherCodexSource, read: async () => { reads.offline++; throw new Error("fixture source offline"); } },
    ],
    ...overrides,
  });
}

function store(document: ClaimDocument): string {
  mkdirSync(storage, { recursive: true });
  const text = JSON.stringify(document.record);
  writeFileSync(join(storage, `${document.claim.spec}#${document.claim.phase}.json`), text);
  return text;
}

test("local list retains healthy sources, exact qualification and unknown claims in one planning read", async () => {
  const workspace = realpathSync(repo.dir);
  const documents = [claimDocument({ workspace }),
    claimDocument({ workspace, phase: "2", ref: { source: claudeSource, id: "same" }, sessionName: "Claude worker" }),
    claimDocument({ workspace, phase: "3", ref: { source: otherCodexSource, id: "same" } }),
    claimDocument({ workspace, phase: "4", ref: { source: codexSource, id: "closed" } }),
    claimDocument({ workspace: "/missing", phase: "5", ref: { source: codexSource, id: "gone" } })];
  const stored = documents.map((document) => ({ document, bytes: store(document) }));
  expect(await command().run(repo.dir, ["list"])).toBe([
    `alpha#1  live  session same  ${workspace}`,
    `alpha#2  live  Claude worker  ${workspace}`,
    `alpha#3  unknown  session same  ${workspace}`,
    `alpha#4  closed  session closed  ${workspace}`,
    "alpha#5  gone  session gone  /missing",
  ].join("\n"));
  expect(reads).toEqual({ storage: 1, worktrees: 1, base: 1, claude: 1, codex: 1, offline: 1 });
  for (const { document, bytes } of stored) expect(readFileSync(join(storage, `alpha#${document.claim.phase}.json`), "utf8")).toBe(bytes);
});

test("base completion uses the injected base state only after exact-source absence", async () => {
  store(claimDocument({ ref: { ...claimant, id: "ended" } }));
  const base = new Map([["alpha", { spec: { name: "alpha", dir: "/base/docs/specs/alpha" },
    hasProgress: true, phases: [phaseState({ id: "1", done: true })] }]]);
  expect(await command({ readBaseStates: async () => ({ ok: true, value: base }) }).run(repo.dir, ["list"]))
    .toBe("alpha#1  done  session ended  /repo");
});

test("listing from a linked worktree reads the common claim storage", async () => {
  store(claimDocument());
  const tree = repo.linked;
  expect(await command().run(tree.dir, ["list"])).toBe("alpha#1  live  session same  /repo");
  expect(reads.storage).toBe(1);
});

test("legacy claims require explicit Claude source binding before source reads", async () => {
  mkdirSync(storage, { recursive: true });
  const file = join(storage, "alpha#1.json");
  const text = JSON.stringify({ spec: "alpha", phase: "1", workspace: "/repo", claimedAt: "now", sessionId: "same", future: true });
  writeFileSync(file, text);
  expect(await command().run(repo.dir, ["list"])).toContain("explicit legacy Claude source");
  expect(reads.base + reads.codex + reads.claude + reads.offline).toBe(0);
  expect(await command({ legacySource: claudeSource }).run(repo.dir, ["list"])).toBe("alpha#1  live  session same  /repo");
  expect(readFileSync(file, "utf8")).toBe(text);
});

test("unsupported storage refuses instead of omitting a row or reporting no claims", async () => {
  const document = claimDocument();
  const text = store({ ...document, record: { ...document.record, schemaVersion: 99 } });
  expect(await command().run(repo.dir, ["list"])).toContain("claim: claim alpha#1.json: unsupported claim schema version");
  expect(reads.base + reads.codex + reads.claude + reads.offline).toBe(0);
  expect(readFileSync(join(storage, "alpha#1.json"), "utf8")).toBe(text);
});

test("unconfigured sources remain unknown despite a same-ID healthy observation", async () => {
  store(claimDocument({ ref: { source: { runtime: "codex", key: "unconfigured" }, id: "same" } }));
  expect(await command().run(repo.dir, ["list"])).toBe("alpha#1  unknown  session same  /repo");
});

test("failed worktree or base evidence refuses without reading session sources", async () => {
  store(claimDocument());
  const runner: RuntimeClaimListDeps["runner"] = { run(argv, options) {
    return argv.includes("worktree") ? { code: 1, stdout: "", stderr: "fixture list failed" } : repo.runner.run(argv, options);
  } };
  expect(await command({ runner }).run(repo.dir, ["list"])).toBe("claim: git worktree list failed: fixture list failed");
  expect(await command({ readBaseStates: async () => ({ ok: false, reason: "base unavailable" }) }).run(repo.dir, ["list"]))
    .toBe("claim: base unavailable");
  expect(reads.codex + reads.claude + reads.offline).toBe(0);
});

test("no stored claims preserves empty text without creating storage", async () => {
  expect(await command().run(repo.dir, ["list"])).toBe("claim: no claims");
  expect(existsSync(storage)).toBe(false);
});

test("mutation and malformed requests refuse before any dependency access", async () => {
  const configured = command({ runner: { run() { throw new Error("must not run Git"); } } });
  for (const args of [["take", "alpha", "1"], ["release", "alpha"], ["list", "--take-over"], []]) {
    expect(await configured.run(repo.dir, args)).toBe("claim: qualified local reader supports only claim list; shared mutations are unavailable");
  }
  expect(reads).toEqual({ storage: 0, worktrees: 0, base: 0, claude: 0, codex: 0, offline: 0 });
});
