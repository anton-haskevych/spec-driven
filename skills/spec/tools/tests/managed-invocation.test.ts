import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { installerCatalogs } from "../runtime/codex/installed-cycle";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { runManagedInvocation, type ManagedInvocation } from "../runtime/codex/managed-invocation";

function fixture() {
  const calls: string[] = [];
  const trap = async (): Promise<never> => {
    calls.push("unexpected authority");
    throw Error("private transport details");
  };
  const catalogs: RestartCatalogs = { claude: { run: trap }, codex: { source: LOCAL_CODEX, request: trap } };
  return { calls, readers: { ...catalogs, sessions: trap, readProject: trap, authorize: trap, read: trap } };
}

test("isolated trial dependencies can supply only the two installation catalogs", () => {
  const { readers } = fixture();
  expect(installerCatalogs()).toBeUndefined();
  expect(installerCatalogs(readers)).toEqual({ claude: readers.claude, codex: readers.codex });
});

test("no invocation accepts a caller identity, native receipt, approval or catalog override", async () => {
  const { calls, readers } = fixture();
  for (const action of ["execute", "resume", "confirm-resume", "note", "handoff", "confirm-handoff"] as const) {
    const target = { spec: "alpha", phase: "1" };
    const input: ManagedInvocation = action === "note" ? { ...target, action, note: "Next" } : { ...target, action };
    for (const change of [{ sessionId: "own" }, { expectedOwn: { id: "own" } }, { receipt: "local" }, { turn: "other" },
      { confirmed: true }, { restarted: true }, { revision: "other" }, { catalogs: {} }, { plan: "files" }, { fresh: true }]) {
      expect(await runManagedInvocation({ ...input, ...change }, readers)).toMatchObject({ ok: false, status: "blocked" });
    }
  }
  expect(calls).toEqual([]);
});

test("a fabricated update confirmation cannot reach the installed catalogs", async () => {
  const { calls, readers } = fixture();
  const input: ManagedInvocation = { action: "update", spec: "alpha", phase: "1", task: "#1", evidence: "tests/checkout.ts" };
  Reflect.set(input, "action", "confirm-update");
  const result = await runManagedInvocation(input, {
    get claude() { calls.push("claude catalog"); return readers.claude; },
    get codex() { calls.push("codex catalog"); return readers.codex; },
  });
  expect(result).toMatchObject({ ok: false, status: "blocked" });
  expect(calls).toBeEmpty();
});

test("reject ambiguous phases and empty notes before reading the host", async () => {
  const { calls, readers } = fixture();
  for (const phase of ["", "next", "1 2", "phase-1", " 1", "2; execute"]) {
    expect((await runManagedInvocation({ action: "resume", spec: "alpha", phase }, readers)).ok).toBeFalse();
  }
  for (const note of ["", "  ", "## Needs you\n\n- Keep an open question"]) {
    expect((await runManagedInvocation({ action: "note", spec: "alpha", phase: "1", note }, readers)).ok).toBeFalse();
  }
  expect(calls).toBeEmpty();
});
