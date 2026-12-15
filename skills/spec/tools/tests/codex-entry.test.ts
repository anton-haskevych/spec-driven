import { expect, test } from "bun:test";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { strictRunner } from "./stub-runner";

const request: CodexEntryRequest = {
  cwd: "/pilot", legacyProjectDir: "/legacy", revision: "sha256:" + "a".repeat(64),
  request: { mode: "execute", name: "checkout", hint: "2" },
};

function isolatedInputs() {
  return {
    runner: strictRunner([]), assets: { root: "/package", version: "1.0.0", revision: request.revision },
    env: { CODEX_THREAD_ID: "native-own" }, now: () => "2026-11-09T12:00:00Z",
    async observe() { throw Error("unexpected session lookup"); },
  } satisfies CodexEntryDeps;
}

test("missing/conflicting identity and wrong candidate revision refuse before Git/native work", async () => {
  const deps = isolatedInputs();
  for (const env of [{}, { CODEX_THREAD_ID: "native-own", CLAUDE_CODE_SESSION_ID: "native-own" }, { CLAUDE_CODE_SESSION_ID: "claude" }]) {
    expect((await runCodexEntry(request, { ...deps, env })).ok).toBe(false);
  }
  const result = await runCodexEntry({ ...request, revision: "sha256:wrong" }, deps);
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("candidate revision") });
  expect(deps.runner.calls).toEqual([]);
});

test("unsupported modes/actions and inference refuse before any native reads or legacy dispatch", async () => {
  const deps = isolatedInputs();
  for (const command of [["claim", "take", "checkout", "2"], ["trees", "prune", "--apply"], ["push"], ["phase", "deployed", "checkout", "2", "--land"]]) {
    expect(await runCodexEntry({ ...request, command }, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("local-pilot") });
  }
  expect((await runCodexEntry({ ...request, request: { mode: "review", name: "checkout", hint: "2" } }, deps)).ok).toBe(false);
  expect((await runCodexEntry({ ...request, request: { mode: "execute" } }, deps)).ok).toBe(false);
  expect(deps.runner.calls).toEqual([]);
});
