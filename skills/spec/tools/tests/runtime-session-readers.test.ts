import { codexHost } from "../runtime/codex/worker-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeThread } from "./codex-fixture";
import { describe, expect, test } from "bun:test";
import { claudeSessionReader } from "../runtime/claude/sessions";
import { readSessionSnapshot } from "../runtime/read-sessions";
import { liveSession } from "./factories";

const claude = { runtime: "claude", key: "fixture-home" } as const;
const observedAt = "2026-11-09T04:00:00.000Z";

describe("source-bound session readers", () => {
  test("Claude reader keeps file/PID access injected and runs it once per snapshot", async () => {
    let loads = 0;
    const reader = claudeSessionReader(claude, () => { loads++; return { ok: true, value: [liveSession({ sessionId: "own", parkedJobId: "job" })] }; });
    const result = await readSessionSnapshot([reader], observedAt);
    expect(loads).toBe(1);
    expect(result).toMatchObject({ ok: true, value: { sessions: [{ ref: { source: claude, id: "own" }, continuation: { source: claude, id: "job" }, observedAt }] } });
  });

  test("a list nobody can read is unavailable, never empty", async () => {
    expect(await readSessionSnapshot([claudeSessionReader(claude, () => ({ ok: false, reason: "unreadable session file" }))], observedAt)).toEqual({ ok: true, value: {
      sessions: [], coverage: [{ source: claude, state: "unavailable", reason: "unreadable session file" }],
    } });
  });
});

test("a partial daemon scan keeps loaded threads and closes the connection", async () => {
  let closed = false;
  const host = codexHost(async () => ({ ok: true, value: {
    close() { closed = true; },
    async request(method, params) {
      if (method === "thread/loaded/list") return { ok: true, value: { data: ["seen", "missing"], nextCursor: null } };
      if (params.threadId === "seen") return { ok: true, value: nativeThread("seen", "/repo") };
      return { ok: false, reason: "socket closed" };
    },
  } }));
  const result = await readSessionSnapshot([host.sessions], observedAt, [{ runtime: "codex", key: "other" }]);
  expect(result).toMatchObject({ ok: true, value: {
    sessions: [{ ref: { source: LOCAL_CODEX, id: "seen" }, observedAt }],
    coverage: [{ state: "unavailable", reason: expect.stringContaining("connection lost") },
      { source: { key: "other" }, state: "unavailable", reason: expect.stringContaining("no configured reader") }],
  } });
  expect(closed).toBe(true);
});
