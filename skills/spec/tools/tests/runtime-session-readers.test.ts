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
