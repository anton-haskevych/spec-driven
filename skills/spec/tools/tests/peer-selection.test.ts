import { expect, test } from "bun:test";
import { writerSelectionReader, type WriterSelectionSession } from "../runtime/codex/writer-selection";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";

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

