import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { inspectCandidate } from "../runtime/codex/candidate";
import { discoverWriterPair, type WriterPairPort, type WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { writerSelectionReader, type WriterSelectionPort, type WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { SessionSnapshot, SourceRef } from "../runtime/sessions";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree } from "./tree";

const cwd = "/project";
const revision = "sha256:" + "a".repeat(64);
const assetsAtLoad = { root: "/plugin", version: "2.82.0", revision };
const id = "same-name";
const uuid = "active-init";
const turn = { id: "active-turn", status: "inProgress" };
const plugin = { name: "spec-driven", source: "spec-driven@spec-driven-marketplace", path: "/plugin", version: assetsAtLoad.version };
const init = { type: "system", subtype: "init", uuid, session_id: id, cwd, plugins: [plugin] };
const skill = { type: "skill", name: "spec-execute", path: join(assetsAtLoad.root, "skills/spec-execute/SKILL.md") };
const text = { type: "text", text: "private request" };
const params = { threadId: id, input: [text, skill] };

function claude() {
  const ref = { source: CLAUDE_CODE_SOURCE, id };
  const receipt = { kind: "claude-init", ref, cwd, assetsAtLoad, init } as const;
  return { ref, cwd, active: { kind: receipt.kind, uuid }, receipts: [receipt] } satisfies WriterSelectionSession;
}

function codex() {
  const ref = { source: LOCAL_CODEX, id };
  const receipt = { kind: "codex-skill", ref, cwd, assetsAtLoad, params, result: { turn } } as const;
  return { ref, cwd, active: { kind: receipt.kind, turn }, receipts: [receipt] } satisfies WriterSelectionSession;
}

function fixture(row: WriterSelectionSession) {
  const source = row.ref.source;
  const snapshot = { cwd, source, state: "complete" as const, sessions: [row] };
  const port: WriterSelectionPort = { revision, async read() { return { ok: true, value: snapshot }; } };
  const read = (signal = new AbortController().signal, expected: SourceRef = source) =>
    writerSelectionReader(port)(cwd, expected, signal);
  return { port, read, snapshot };
}

async function loaded(row: WriterSelectionSession) {
  const result = await fixture(row).read();
  if (!result.ok) throw Error(result.reason);
  const value = result.value satisfies Omit<WriterSourceEvidence, "installations">;
  expect(JSON.stringify(value)).not.toContain("private request");
  return value.sessions[0]?.loaded;
}

test("matches the current marketplace init and the active turn's selected alias without copying the prompt", async () => {
  expect(await loaded(claude())).toEqual([{ kind: "claude-init", selectionId: uuid, path: plugin.path, revisionAtLoad: revision }]);
  expect(await loaded(codex())).toEqual([{ kind: "codex-skill", selectionId: turn.id, path: skill.path, revisionAtLoad: revision }]);
});

test("missing, conflicting, unpinned or foreign receipts never classify sessions as nonparticipants", async () => {
  for (const row of [claude(), codex()]) {
    const receipt = row.receipts[0]!;
    for (const receipts of [[], [receipt, receipt], [{ ...receipt, cwd: "/another" }],
      [{ ...receipt, ref: { ...row.ref, id: "another" } }],
      [{ ...receipt, ref: { id, source: { ...row.ref.source, key: "other-host" } } }],
      [{ ...receipt, assetsAtLoad: { ...assetsAtLoad, root: "/plugin-alias" } }],
      [{ ...receipt, assetsAtLoad: { ...assetsAtLoad, revision: "sha256:" + "b".repeat(64) } }],
      [{ ...receipt, assetsAtLoad: { ...assetsAtLoad, revision: "" } }]]) {
      expect(await loaded({ ...row, receipts })).toEqual([]);
    }
    expect(await loaded({ ...row, active: undefined })).toEqual([]);
  }
});

test("a previous init, an ambiguous plugin or a mismatched native session cannot attest a resumed process", async () => {
  const row = claude();
  const receipt = row.receipts[0]!;
  const check = (event: unknown) => loaded({ ...row, receipts: [{ ...receipt, init: event }] });
  for (const patch of [{ type: "user" }, { subtype: "result" }, { session_id: "other" }, { uuid: "previous" },
    { cwd: "/another" }, { plugins: [] }, { plugins: [null, plugin] }, { plugins: [plugin, plugin] },
    { plugins: [plugin, { ...plugin, name: "another" }] }, { plugins: Array(500).fill(plugin) }]) {
    expect(await check({ ...init, ...patch })).toEqual([]);
  }
  for (const patch of [{ version: "old" }, { path: "/other" }, { source: "spec-driven@inline" }, { name: "other" }]) {
    expect(await check({ ...init, plugins: [{ ...plugin, ...patch }] })).toEqual([]);
  }
});

test("only an explicit canonical or matching alias input on the acknowledged active turn can attest Codex", async () => {
  const row = codex();
  const receipt = row.receipts[0]!;
  const check = (input: unknown, result: unknown = { turn }) =>
    loaded({ ...row, receipts: [{ ...receipt, params: input, result }] });
  const main = { type: "skill", name: "spec", path: "/plugin/skills/spec/SKILL.md" };
  for (const selection of [main, skill]) {
    for (const name of [selection.name, "spec-driven:" + selection.name]) {
      expect(await check({ threadId: id, input: [{ ...selection, name }] }))
        .toEqual([{ kind: "codex-skill", selectionId: turn.id, path: selection.path, revisionAtLoad: revision }]);
    }
  }
  for (const input of [[text], [{ type: "text", text: skill.path }], [main, skill], [skill, skill], [skill, null],
    [{ ...skill, name: main.name }], [{ ...skill, path: main.path }], [{ ...skill, path: "/other" }],
    [{ ...skill, type: "mention" }], [skill, ...Array(500).fill(text)]]) {
    expect(await check({ threadId: id, input })).toEqual([]);
  }
  for (const patch of [{ threadId: "other" }, { cwd: "/another" }]) expect(await check({ ...params, ...patch })).toEqual([]);
  for (const stale of [{ ...turn, id: "earlier" }, { ...turn, status: "completed" }, undefined]) {
    expect(await check(params, { turn: stale })).toEqual([]);
    expect(await loaded({ ...row, active: { ...row.active, turn: stale } })).toEqual([]);
  }
});

test("wrong host, malformed snapshots, partial coverage and duplicate process rows refuse the observation", async () => {
  const row = codex();
  const ref = { ...row.ref, id: "other" };
  const duplicateTurn = { ...row, ref, receipts: [{ ...row.receipts[0]!, ref, params: { ...params, threadId: ref.id } }] };
  const { snapshot, read, port } = fixture(row);
  for (const patch of [{ source: CLAUDE_CODE_SOURCE }, { cwd: "/different" }, { state: "partial" as const },
    { sessions: [claude()] }, { sessions: [row, row] }, { sessions: [row, duplicateTurn] }, { sessions: Array(401).fill(row) }]) {
    port.read = async () => ({ ok: true, value: { ...snapshot, ...patch } });
    expect((await read()).ok).toBeFalse();
  }
});

test("cancellation, unavailable host and unresponsive port refuse once with no private details", async () => {
  const { read, port } = fixture(codex());
  let calls = 0;
  port.read = async () => { calls++; throw Error("private request"); };
  expect((await read(AbortSignal.abort())).ok).toBeFalse();
  expect((await read(undefined, { ...LOCAL_CODEX, key: "other" })).ok).toBeFalse();
  expect(calls).toBe(0);
  const result = await read();
  expect(result.ok).toBeFalse();
  expect(JSON.stringify(result)).not.toContain("private request");
  expect(calls).toBe(1);
  port.read = () => new Promise(() => {});
  expect((await read(AbortSignal.timeout(20))).ok).toBeFalse();
});

test("pair discovery refuses a changed active turn despite the same session, installation and bytes", async () => {
  const tree = createTree("writer-selection-");
  try {
    const dir = realpathSync(tree.root);
    const roots = { codex: realpathSync(join(import.meta.dir, "../../../..")), claude: join(dir, "plugin") };
    copyCandidateFiles(roots.claude);
    const assets = inspectCandidate(roots.codex);
    if (!assets.ok) throw Error(assets.reason);
    const { revision, version } = assets.value;
    const own = codex().ref;
    const initial: SessionSnapshot = {
      sessions: [runtimeSession(own, { cwd: dir, status: "busy" })],
      coverage: [LOCAL_CODEX, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" })),
    };
    let current = turn;
    let replacement = turn;
    const readSelections = writerSelectionReader({ revision, async read(cwd, source) {
      const selected = { ...skill, path: join(roots.codex, "skills/spec-execute/SKILL.md") };
      const receipt = { ...codex().receipts[0]!, cwd, assetsAtLoad: assets.value,
        params: { threadId: id, input: [selected] }, result: { turn: current } };
      const active = { kind: receipt.kind, turn: current };
      const sessions = source.runtime === "codex" ? [{ ref: own, cwd, active, receipts: [receipt] }] : [];
      return { ok: true, value: { cwd, source, state: "complete", sessions } };
    } });
    const port: WriterPairPort = {
      async sessions() {
        return { ok: true, value: { own, initial, async refreshSessions() {
          current = replacement;
          return { ok: true, value: initial };
        } } };
      },
      async readHost(cwd, source, signal) {
        const result = await readSelections(cwd, source, signal);
        if (!result.ok) return result;
        const installations = [{ id: plugin.source, root: roots[source.runtime], version, enabled: true }];
        return { ok: true, value: { ...result.value, installations } };
      },
    };
    expect((await discoverWriterPair(dir, "codex", port)).ok).toBeTrue();
    replacement = { ...turn, id: "another-turn" };
    expect((await discoverWriterPair(dir, "codex", port)).ok).toBeFalse();
  } finally { tree.cleanup(); }
});
