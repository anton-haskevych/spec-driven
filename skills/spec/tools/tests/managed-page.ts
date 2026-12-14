import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { ManagedPageDeps } from "../page/managed";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { PAGE_NOW } from "./page-fixture";
import { claimant, runtimeSession } from "./runtime-claim-factories";
import type { Writable } from "./tree";

export const claude = { source: CLAUDE_CODE_SOURCE, id: claimant.id };
export const floor = ".git/spec-board/writer-floor.json";
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };

export function pageWriter(dir: string, repo: Writable, runner: Runner, read: ManagedPageDeps["read"], own = claimant) {
  const generation = crypto.randomUUID();
  const installations = [claude, claimant].map(({ source }) => ({
    source, candidate: { ...candidate, root: source.runtime === own.source.runtime ? root : "/other" },
  }));
  const origin = claimOriginKey(gitAt(dir, runner));
  if (!origin.ok) throw Error(origin.reason);
  repo.write(floor, JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
  const snapshot: SessionSnapshot = {
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
    sessions: [runtimeSession(own, { cwd: dir })],
  };
  const deps: ManagedPageDeps = {
    own, runner, read, installations, now: () => PAGE_NOW,
    inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    refreshSessions: async () => ({ ok: true, value: snapshot }),
    ...(own.source.runtime === "claude" ? {
      env: {}, readClaudeInitiator: () => ({ ok: true, value: { binding: own } }),
    } : { env: { CODEX_THREAD_ID: own.id } }),
  };
  return { generation, deps, snapshot };
}
