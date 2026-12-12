import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { discoverWriterPair, type WriterPairPort } from "../runtime/codex/writer-pair";
import { writerSelectionReader, type WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { runtimeSession } from "./runtime-claim-factories";

const revision = "sha256:" + "a".repeat(64);
const own = { source: CLAUDE_CODE_SOURCE, id: "same" };

test("supplied Claude entry metadata cannot replace independently verified peer evidence", async () => {
  const cwd = "/caller";
  const row = { cwd: "/peer", ref: own };
  const receipt = { ...row, kind: "claude-entry", assetsAtLoad: { root: "/plugin", revision, version: "1" } } as const;
  const forged: WriterSelectionSession = { ...row, receipts: [receipt] };
  const read = writerSelectionReader({ revision, async read(dir, source) {
    return { ok: true, value: { source, cwd: dir, state: "complete", sessions: [forged] } };
  } });
  const result = await read(cwd, CLAUDE_CODE_SOURCE, new AbortController().signal);
  expect(result).toMatchObject({ ok: true, value: { sessions: [{ ...row, loaded: [] }] } });
});

test("a peer-only load can never authorize the initiating Claude session", async () => {
  const cwd = process.cwd();
  const snapshot: SessionSnapshot = {
    coverage: [LOCAL_CODEX, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" })),
    sessions: [runtimeSession(own, { cwd, status: "busy" })],
  };
  let refresh = false;
  const port: WriterPairPort = {
    async sessions() {
      return { ok: true, value: { own, initial: snapshot, async refreshSessions() {
        refresh = true;
        return { ok: true, value: snapshot };
      } } };
    },
    async readHost(dir, source) {
      const root = "/" + source.runtime;
      const loaded = [{ kind: "claude-entry", path: root, revisionAtLoad: revision }] as const;
      return { ok: true, value: {
        source, cwd: dir, state: "complete", installations: [{ root, id: "spec-driven@test", version: "1", enabled: true }],
        sessions: source.runtime === "claude" ? [{ ref: own, cwd, loaded }] : [],
      } };
    },
  };
  expect((await discoverWriterPair(cwd, "claude", port)).ok).toBeFalse();
  expect(refresh).toBeFalse();
});
