import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { isolatedClaudeWriterReader } from "../runtime/claude/isolated-writer";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { discoverWriterPair, type WriterPairPort } from "../runtime/codex/writer-pair";
import { writerSelectionReader, type WriterSelectionPort, type WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE as source } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const signal = new AbortController().signal;
const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
let tree: Tree;
let cwd: string;
let candidate: CandidateAssets;

beforeAll(() => {
  tree = createTree("inline-writer-");
  cwd = realpathSync(tree.root);
  const root = join(cwd, "inline");
  copyCandidateFiles(root);
  const result = inspectCandidate(root);
  if (!result.ok) throw Error(result.reason);
  candidate = result.value;
});
afterAll(() => tree?.cleanup());

function fixture(id = crypto.randomUUID(), uuid = crypto.randomUUID(), assetsAtLoad = candidate) {
  const ref = { source, id };
  const plugin = { name: "spec-driven", source: "spec-driven@inline", path: assetsAtLoad.root, version: assetsAtLoad.version };
  const init = { type: "system", subtype: "init", session_id: id, uuid, cwd, plugins: [plugin], private: "private payload" };
  const receipt = { kind: "claude-init", ref, cwd, assetsAtLoad, init } as const;
  const active = { kind: receipt.kind, uuid };
  const row = { ref, cwd, active, receipts: [receipt] } satisfies WriterSelectionSession;
  return { row, receipt, active, init, plugin };
}

function port(sessions: WriterSelectionSession[]): WriterSelectionPort {
  return { revision: candidate.revision, async read() {
    return { ok: true, value: { source, cwd, state: "complete", sessions } };
  } };
}

function read(...rows: WriterSelectionSession[]) {
  return isolatedClaudeWriterReader(port(rows))(cwd, source, signal);
}

test("live inline sessions share one verified installation and retain their own init identities", async () => {
  const rows = [fixture().row, fixture().row];
  const reader = isolatedClaudeWriterReader(port(rows));
  const result = await reader(cwd, source, signal);
  expect(result).toEqual({ ok: true, value: {
    source, cwd, state: "complete", installations: [{ id: "spec-driven@inline", enabled: true, ...candidate }],
    sessions: rows.map(({ ref, active }) => ({ ref, cwd, loaded: [
      { kind: "claude-init", selectionId: active.uuid, path: candidate.root, revisionAtLoad: candidate.revision },
    ] })),
  } });
  expect(JSON.stringify(result)).not.toContain("private payload");
  const regular = await writerSelectionReader(port(rows))(cwd, source, signal);
  expect(regular.ok && regular.value.sessions.map(row => row.loaded)).toEqual([[], []]);
});

test("requires a unique active Claude init for each session, bound to the same root and cwd", async () => {
  const { row, receipt, init, plugin } = fixture();
  const changed = (event: unknown) => read({ ...row, receipts: [{ ...receipt, init: event }] });
  for (const patch of [{ type: "user" }, { subtype: "result" }, { session_id: crypto.randomUUID() },
    { uuid: crypto.randomUUID() }, { cwd: candidate.root }, { plugins: [] }, { plugins: [null, plugin] },
    { plugins: [plugin, plugin] }, { plugins: [plugin, { ...plugin, name: "other", source: "other@inline" }] }]) {
    expect((await changed({ ...init, ...patch })).ok).toBeFalse();
  }
  for (const patch of [{ path: codexRoot }, { version: "0.1.0" }, { source: "spec-driven@spec-driven-marketplace" }]) {
    expect((await changed({ ...init, plugins: [{ ...plugin, ...patch }] })).ok).toBeFalse();
  }
  for (const patch of [{ active: undefined }, { receipts: [] }, { receipts: [receipt, receipt] },
    { receipts: [{ ...receipt, cwd: candidate.root }] }, { receipts: [{ ...receipt, ref: fixture().row.ref }] },
    { ref: { ...row.ref, source: LOCAL_CODEX } }, { cwd: candidate.root }]) {
    expect((await read({ ...row, ...patch })).ok).toBeFalse();
  }
  expect((await read()).ok).toBeFalse();
  expect((await read(row, fixture(init.session_id).row)).ok).toBeFalse();
  expect((await read(row, fixture(undefined, init.uuid).row)).ok).toBeFalse();
  const second = fixture(undefined, undefined, { ...candidate, root: codexRoot }).row;
  expect((await read(second)).ok).toBeTrue();
  expect((await read(row, second)).ok).toBeFalse();
});

test("a load pin is independent of both the init payload and the current package bytes", async () => {
  const { row, receipt } = fixture();
  for (const patch of [{ root: codexRoot }, { version: "0.0.1" }, { revision: "sha256:" + "a".repeat(64) }]) {
    const assetsAtLoad = { ...candidate, ...patch };
    expect((await read({ ...row, receipts: [{ ...receipt, assetsAtLoad }] })).ok).toBeFalse();
  }
  const reader = isolatedClaudeWriterReader(port([row]));
  const file = join(candidate.root, "skills/spec/resume.md");
  const before = readFileSync(file);
  try {
    expect((await reader(cwd, source, signal)).ok).toBeTrue();
    writeFileSync(file, "same version, changed package");
    expect((await reader(cwd, source, signal)).ok).toBeFalse();
  } finally {
    writeFileSync(file, before);
  }
});

test("cancellation, partial coverage, wrong hosts and failed reads cannot attest an inline session", async () => {
  const input = port([fixture().row]);
  const reader = isolatedClaudeWriterReader(input);
  expect((await reader(cwd, source, AbortSignal.abort())).ok).toBeFalse();
  expect((await reader(cwd, LOCAL_CODEX, signal)).ok).toBeFalse();
  expect((await reader(candidate.root, source, signal)).ok).toBeFalse();
  input.read = async () => ({ ok: true, value: { source, cwd, state: "partial", sessions: [fixture().row] } });
  expect((await isolatedClaudeWriterReader(input)(cwd, source, signal)).ok).toBeFalse();
  input.read = async () => { throw Error("private payload"); };
  const failed = await isolatedClaudeWriterReader(input)(cwd, source, signal);
  expect(failed.ok).toBeFalse();
  expect(JSON.stringify(failed)).not.toContain("private payload");
  input.read = () => new Promise(() => {});
  expect((await isolatedClaudeWriterReader(input)(cwd, source, AbortSignal.timeout(20))).ok).toBeFalse();
});

test("pair discovery rejects a new Claude init between observations of the same two live sessions", async () => {
  const { row } = fixture();
  const own = { source: LOCAL_CODEX, id: row.ref.id };
  const initial: SessionSnapshot = {
    sessions: [own, row.ref].map(ref => runtimeSession(ref, { cwd, status: "busy" })),
    coverage: [LOCAL_CODEX, source].map(source => ({ source, state: "complete" })),
  };
  const rows = [row];
  const claude = isolatedClaudeWriterReader(port(rows));
  let refreshed = row;
  const pair: WriterPairPort = {
    async sessions() {
      return { ok: true, value: { own, initial, async refreshSessions() {
        rows[0] = refreshed;
        return { ok: true, value: initial };
      } } };
    },
    async readHost(dir, requested, cancel) {
      if (requested.runtime === "claude") return claude(dir, requested, cancel);
      const installation = { id: "spec-driven@test", root: codexRoot, version: candidate.version, enabled: true };
      const path = join(codexRoot, "skills/spec/SKILL.md");
      return { ok: true, value: { source: LOCAL_CODEX, cwd, state: "complete", installations: [installation],
        sessions: [{ ref: own, cwd, loaded: [{ kind: "codex-skill", path, revisionAtLoad: candidate.revision }] }] } };
    },
  };
  expect((await discoverWriterPair(cwd, "codex", pair)).ok).toBeTrue();
  refreshed = fixture(row.ref.id).row;
  expect((await discoverWriterPair(cwd, "codex", pair)).ok).toBeFalse();
});
