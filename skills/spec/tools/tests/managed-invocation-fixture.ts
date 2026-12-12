import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { runManagedInvocation, type ManagedInvocation } from "../runtime/codex/managed-invocation";

export function isolatedCatalogs() {
  const cwd = realpathSync(process.cwd());
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const { version } = assets.value;
  const name = "spec-driven-marketplace";
  const id = "spec-driven@" + name;
  const listing = { id, enabled: true, installPath: join(homedir(), "claude-package"), version, scope: "user" };
  const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const skills = ["spec", "spec-execute", "spec-resume", "spec-handoff", "spec-update"].map(skill => ({
    pluginId: id, name: "spec-driven:" + skill, enabled: true, path: join(root, "skills", skill, "SKILL.md"),
  }));
  const catalogs: RestartCatalogs = {
    claude: { async run(argv, opts) {
      assert.deepEqual(argv, ["claude", "plugin", "list", "--json"]);
      assert.equal(opts?.cwd, cwd);
      return { code: 0, stdout: JSON.stringify([listing]), stderr: "" };
    } },
    codex: { source: LOCAL_CODEX, async request(method, params, signal) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(params.cwds, [cwd]);
      if (method === "plugin/installed") return { ok: true, value: {
        marketplaces: [{ name, plugins: [plugin] }], marketplaceLoadErrors: [],
      } };
      assert.equal(method, "skills/list");
      assert.equal(params.forceReload, true);
      return { ok: true, value: { data: [{ cwd, skills, errors: [] }] } };
    } },
  };
  const forbidden = () => { throw Error("catalog replaced native authority"); };
  return { ...catalogs, sessions: forbidden, readProject: forbidden, read: forbidden, authorize: forbidden };
}

type Mode = "configured" | "isolated";
export function update(input: ManagedInvocation, mode: Mode) {
  return runManagedInvocation(input, mode === "isolated" ? isolatedCatalogs() : undefined);
}
export async function pickup(stage: "prepare" | "confirm", phase: string, mode: Mode) {
  const result = await runManagedInvocation({ action: stage === "prepare" ? "resume" : "confirm-resume", spec: "alpha", phase },
    mode === "isolated" ? isolatedCatalogs() : undefined);
  if (result.ok) {
    assert.equal(result.value.kind, stage === "prepare" ? "orientation" : "working");
    assert.ok(!("receipt" in result.value));
    if (result.value.kind === "working") assert.equal(result.value.plan, mode === "isolated" ? "joined" : "files");
  }
  return result;
}

export async function handoff(method: string, [spec, phase, note]: [string, string, string?], mode: Mode) {
  const input: ManagedInvocation = method === "writeNativeHandoffNote"
    ? { action: "note", spec, phase, note: note! }
    : { action: method.startsWith("prepare") ? "handoff" : "confirm-handoff", spec, phase, ...(note && { note }) };
  const result = await runManagedInvocation(input, mode === "isolated" ? isolatedCatalogs() : undefined);
  if (!result.ok) return result;
  const { value } = result;
  if (value.kind === "closed") return { ok: true, value: value.verdict };
  if (value.kind === "publication") {
    assert.equal(value.plan, mode === "isolated" ? "joined" : "files");
    return { ok: true, value: value.question };
  }
  assert.equal(value.kind, "note-saved");
  return { ok: true, value: true };
}
