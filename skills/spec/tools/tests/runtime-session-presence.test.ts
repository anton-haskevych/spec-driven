import { expect, test } from "bun:test";
import { sessionPresence } from "../runtime/session-presence";
import type { SessionSnapshot } from "../runtime/sessions";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

test("exact observations win over unavailable or contradictory coverage", () => {
  expect(sessionPresence(claimant, { sessions: [runtimeSession()], coverage: [] })).toBe("live");
  expect(sessionPresence(claimant, { sessions: [runtimeSession()], coverage: [
    { source: codexSource, state: "complete" }, { source: codexSource, state: "unavailable", reason: "partial" },
  ] })).toBe("live");
});

test("equal IDs in another runtime or source never prove presence", () => {
  const snapshot: SessionSnapshot = { sessions: [runtimeSession({ source: claudeSource, id: "same" }),
    runtimeSession({ source: otherCodexSource, id: "same" })], coverage: [{ source: codexSource, state: "complete" }] };
  expect(sessionPresence(claimant, snapshot)).toBe("absent");
});

test("absence requires exactly one healthy coverage entry for the claimant source", () => {
  for (const state of ["complete", "verified-absent"] as const) {
    expect(sessionPresence(claimant, { sessions: [], coverage: [{ source: codexSource, state },
      { source: otherCodexSource, state: "unavailable", reason: "offline" }] })).toBe("absent");
  }
  for (const coverage of [[], [{ source: otherCodexSource, state: "complete" }],
    [{ source: codexSource, state: "unavailable", reason: "offline" }],
    [{ source: codexSource, state: "complete" }, { source: codexSource, state: "complete" }]] satisfies SessionSnapshot["coverage"][]) {
    expect(sessionPresence(claimant, { sessions: [], coverage })).toBe("unknown");
  }
});

test("a parked tab remains observed without aliasing its continuation", () => {
  const continuation = { source: codexSource, id: "background-job" };
  const snapshot: SessionSnapshot = { sessions: [runtimeSession(claimant, { continuation })],
    coverage: [{ source: codexSource, state: "complete" }] };
  expect(sessionPresence(claimant, snapshot)).toBe("live");
  expect(sessionPresence(continuation, snapshot)).toBe("absent");
});
