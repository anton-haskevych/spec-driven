import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { installedSelection, InstalledSelection, InstalledSelectionDeps } from "../runtime/codex/installed-selection";
import type { WriterProjectEvidence } from "../runtime/codex/writer-pair";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { RuntimeId, SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";

const marketplace = "spec-driven-marketplace";
const id = "spec-driven@" + marketplace;
export const own = { claude: { source: CLAUDE_CODE_SOURCE, id: "namesake" }, codex: { source: LOCAL_CODEX, id: "namesake" } };

type Assets = { cwd: string; roots: Record<RuntimeId, string>; revision: string; version: string };

function proof({ cwd, roots, version }: Assets, runtime: RuntimeId, selectionId: string, pin: string): WriterSelectionSession {
  const ref = own[runtime];
  const assetsAtLoad = { root: roots[runtime], revision: pin, version };
  if (runtime === "claude") {
    const plugin = { source: id, name: "spec-driven", path: roots.claude, version };
    const init = { type: "system", subtype: "init", session_id: ref.id, cwd, uuid: selectionId, plugins: [plugin] };
    return { ref, cwd, active: { kind: "claude-init", uuid: selectionId },
      receipts: [{ kind: "claude-init", ref, cwd, init, assetsAtLoad }] };
  }
  const turn = { id: selectionId, status: "inProgress" };
  const skill = { type: "skill", name: "spec-handoff", path: join(roots.codex, "skills/spec-handoff/SKILL.md") };
  const params = { threadId: ref.id, input: [skill] };
  return { ref, cwd, active: { kind: "codex-skill", turn },
    receipts: [{ kind: "codex-skill", ref, cwd, params, result: { turn }, assetsAtLoad }] };
}

export function installedFixture(assets: Assets, runtime: RuntimeId, discover: typeof installedSelection) {
  const { cwd, roots, version, revision } = assets;
  const listing = { id, version, installPath: roots.claude, scope: "user", enabled: true };
  const claude = asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([listing]) }]]);
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(roots.codex, "skills/spec/SKILL.md") };
  const alias = { ...skill, name: "spec-driven:spec-handoff", path: join(roots.codex, "skills/spec-handoff/SKILL.md") };
  const plugin = { id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const initial: SessionSnapshot = {
    coverage: Object.values(own).map(({ source }) => ({ source, state: "complete" })),
    sessions: Object.values(own).map(ref => runtimeSession(ref, { cwd, status: "busy" })),
  };
  const selectionIds = { claude: "init-event", codex: "active-turn" };
  const pins = { claude: revision, codex: revision };
  const reads: RuntimeId[] = [];
  const requests: string[] = [];
  const refresh = { run() {} };
  const input: InstalledSelection = {
    cwd, expectedOwn: own[runtime], revision, executionPath: runtime === "codex" ? alias.path : roots.claude,
    async read(dir, source) {
      reads.push(source.runtime);
      const sessions = [proof(assets, source.runtime, selectionIds[source.runtime], pins[source.runtime])];
      return { ok: true, value: { source, cwd: dir, state: "complete", sessions } };
    },
  };
  const project: WriterProjectEvidence = {
    currentPath: cwd, holder: { host: "laptop", user: "tester" }, protectedWorkspaces: [{ path: cwd }],
    startDirs: new Map(), physicalDirectories: new Map([[cwd, cwd]]),
    activeRegistrations: [], documents: [], remoteDocuments: [], localJobs: [],
  };
  const inventory: string[] = [];
  const deps: InstalledSelectionDeps = {
    async readProject() {
      inventory.push("project");
      return { ok: true, value: project };
    },
    claude, codex: { source: LOCAL_CODEX, async request(method) {
      requests.push(method);
      const value = method === "plugin/installed"
        ? { marketplaces: [{ name: marketplace, plugins: [plugin] }], marketplaceLoadErrors: [] }
        : { data: [{ cwd, errors: [], skills: [skill, alias] }] };
      return { ok: true, value };
    } },
    async sessions() {
      return { ok: true, value: { own: own[runtime], initial, async refreshSessions() {
        refresh.run();
        return { ok: true, value: initial };
      } } };
    },
  };
  const run = (signal?: AbortSignal) => discover(input, signal, deps);
  return { input, initial, project, inventory, deps, run, claude, alias, reads, requests, selectionIds, pins, refresh };
}
