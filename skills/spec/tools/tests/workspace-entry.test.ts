import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pinThreadDirectories } from "../runtime/codex/workspace-entry";
import { sessionKey } from "../runtime/identity";
import type { RuntimeSession, SessionSnapshot } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const own = { source: LOCAL_CODEX, id: "same" };
const claude = legacyClaudeRef(own.id);
const other = { source: otherCodexSource, id: own.id };
const local = runtimeSession(own, { cwd: "/local" });

function observed(sessions: RuntimeSession[], startDirs = new Map<string, string>()) {
  const snapshot: SessionSnapshot = {
    coverage: sessions.map(({ ref }) => ({ source: ref.source, state: "complete" })),
    sessions,
  };
  return { ok: true, value: { snapshot, startDirs } } as const;
}

test("only a configured Codex thread supplies its captured directory, even among namesakes", () => {
  const input = observed([local, runtimeSession(claude), runtimeSession(other)]);
  const observe = pinThreadDirectories(input.value.snapshot);
  const first = observe(input);
  if (!first.ok) throw Error(first.reason);
  expect(first.value.startDirs).toEqual(new Map([[sessionKey(own), "/local"]]));
  expect(input.value.startDirs.size).toBe(0);
  const launch = new Map([[sessionKey(claude), "/claude"]]);
  const next = observe(observed([local, runtimeSession(claude)], launch));
  if (!next.ok) throw Error(next.reason);
  expect(next.value.startDirs).toEqual(new Map(launch).set(sessionKey(own), "/local"));
  const missing = observe(input);
  if (!missing.ok) throw Error(missing.reason);
  expect(missing.value.startDirs.has(sessionKey(claude))).toBeFalse();
});

test("cwd drift refuses both initial and later threads including after a gap in coverage", () => {
  for (const initial of [[], [local]]) {
    const observe = pinThreadDirectories(observed(initial).value.snapshot);
    if (!initial.length) expect(observe(observed([local])).ok).toBeTrue();
    expect(observe(observed([])).ok).toBeTrue();
    expect(observe(observed([{ ...local, cwd: "/elsewhere" }]))).toMatchObject({
      ok: false, reason: expect.stringContaining("thread directory changed"),
    });
  }
});

test("failed native observations stay failed", () => {
  const observe = pinThreadDirectories(observed([local]).value.snapshot);
  const failure = { ok: false, reason: "source unavailable" } as const;
  expect(observe(failure)).toEqual(failure);
});
