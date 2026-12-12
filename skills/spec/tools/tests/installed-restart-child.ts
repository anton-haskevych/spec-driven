import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runInstalledRestart, type InstalledRestart, type RestartApproval } from "../runtime/codex/installed-restart";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { RuntimeId } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";

export interface RestartFixture extends Pick<RestartApproval, "cwd" | "runtime" | "claudeRoot" | "codexRoot" | "revision"> {
  version: string;
  alias: string;
  sessionId: string;
  wrongVersion: string;
}

async function check({ cwd, runtime, claudeRoot, codexRoot, revision, version, alias, sessionId, wrongVersion }: RestartFixture) {
  const common = join(cwd, ".git");
  const lock = join(common, "spec-board/workspace.lock");
  const floor = join(common, "spec-board/writer-floor.json");
  const refs = { claude: { source: CLAUDE_CODE_SOURCE, id: sessionId }, codex: { source: LOCAL_CODEX, id: sessionId } };
  const ids = { claude: "init-uuid", codex: "active-turn" };
  const expectedOwn = refs[runtime];
  const executionPath = runtime === "codex" ? alias : claudeRoot;
  const approved: RestartApproval = {
    cwd, common, runtime, claudeRoot, codexRoot, revision, own: expectedOwn, holder: { host: hostname(), user: "fixture" },
    executionPath, selectionId: ids[runtime], operation: { action: "activate", restarted: true },
  };
  function session(host: RuntimeId, selectionId: string, loadedVersion: string): WriterSelectionSession {
    const ref = refs[host];
    const assetsAtLoad = { root: host === "codex" ? codexRoot : claudeRoot, version: loadedVersion, revision };
    if (host === "claude") {
      const plugin = { name: "spec-driven", source: "spec-driven@spec-driven-marketplace", path: claudeRoot, version: loadedVersion };
      const init = { type: "system", subtype: "init", uuid: selectionId, session_id: sessionId, cwd, plugins: [plugin] };
      return { ref, cwd, active: { kind: "claude-init", uuid: selectionId },
        receipts: [{ ref, cwd, assetsAtLoad, kind: "claude-init", init }] };
    }
    const turn = { id: selectionId, status: "inProgress" };
    const params = { threadId: sessionId, cwd, input: [{ type: "skill", name: "spec-execute", path: alias }] };
    return { ref, cwd, active: { kind: "codex-skill", turn },
      receipts: [{ ref, cwd, assetsAtLoad, kind: "codex-skill", params, result: { turn } }] };
  }

  function attempt(approval: RestartApproval | null = approved) {
    const state = { approvals: 0, lockedReads: 0, replace: false, versions: { claude: version, codex: version } };
    const input: InstalledRestart = {
      cwd, revision, expectedOwn, executionPath, restarted: true,
      async read(_, source) {
        const host = source.runtime;
        if (host === runtime && existsSync(lock)) state.lockedReads++;
        const changed = state.replace && host === runtime && state.lockedReads === 2;
        const row = session(host, changed ? "resumed" : ids[host], state.versions[host]);
        return { ok: true, value: { cwd, source, state: "complete", sessions: [row] } };
      },
      async readApproval() {
        state.approvals++;
        return approval ? { ok: true, value: approval } : { ok: false, reason: "declined" };
      },
    };
    async function refuse(label: string, approvals: number, lockedReads = 0) {
      const result = await runInstalledRestart(input);
      assert.equal(result.ok, false, label);
      assert.equal(state.approvals, approvals, label + ": " + result.reason);
      assert.equal(state.lockedReads, lockedReads, label);
      assert(!existsSync(floor), label);
      assert(!existsSync(lock), label);
    }
    return { state, input, refuse };
  }

  const missing = attempt();
  missing.input.restarted = false;
  await missing.refuse("missing restart", 0);
  const peer = runtime === "codex" ? "claude" : "codex";
  await attempt(null).refuse("declined restart", 1);
  await attempt({ ...approved, selectionId: ids[peer] }).refuse("another selection", 1);
  await attempt({ ...approved, executionPath: join(codexRoot, "skills/spec/SKILL.md") }).refuse("another entry", 1);
  await attempt({ ...approved, own: refs[peer] }).refuse("namesake", 1);
  writeFileSync(wrongVersion, "");
  await attempt().refuse("wrong catalog version", 0);
  rmSync(wrongVersion);
  const drift = attempt();
  drift.state.replace = true;
  await drift.refuse("new selection before publication", 1, 2);
  for (const host of [runtime, peer] as const) {
    const stale = attempt();
    stale.state.versions[host] = "0.0.1";
    await stale.refuse(host + " receipt has wrong version with matching revision", 0);
  }

  const valid = attempt();
  const result = await runInstalledRestart(valid.input);
  if (!result.ok) throw Error(result.reason);
  assert.equal(valid.state.approvals, 1);
  assert.equal(valid.state.lockedReads, 2);
  assert(!existsSync(lock));
  const original = readFileSync(floor, "utf8");
  const saved = JSON.parse(original);
  assert.equal(saved.generation, result.value);
  assert.deepEqual(saved.installations, [
    { source: CLAUDE_CODE_SOURCE, candidate: { root: claudeRoot, revision, version } },
    { source: LOCAL_CODEX, candidate: { root: codexRoot, revision, version } },
  ]);
  assert.equal((await runInstalledRestart(valid.input)).ok, false);
  assert.equal(readFileSync(floor, "utf8"), original);
}

if (import.meta.main) await check(JSON.parse(process.argv[2]!));
