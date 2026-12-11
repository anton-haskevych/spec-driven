import { lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { planShapeOf } from "../plan/plan-diff";
import { sessionPlanMemory } from "../plan/plan-version";
import { readLocalPlans } from "../plan/read-plans";
import type { CandidateAssets } from "../runtime/codex/candidate";
import { sameSource, sessionKey } from "../runtime/identity";
import type { CodexSource, RuntimeSession } from "../runtime/sessions";
import { pilotAllows, type LocalPilot } from "../runtime/workflow-capabilities";

export const LOCAL_CODEX: CodexSource = { runtime: "codex", key: "configured-local-daemon" };
export const EXPLICIT_CHECKS = "Run explicit lesson recall and doctor. Scope registration does not prove hook trust or delivery.";
const SCOPE = "scope.json";

export interface HookScope {
  root: string;
  revision: string;
  cwd: string;
  spec: string;
}

interface ScopeDeps {
  assets: CandidateAssets;
  runner: Runner;
  now(): string;
  hookStateDir?: string;
}

export function hookDir(id: string, dir = tmpdir()): string {
  const key = sessionKey({ source: LOCAL_CODEX, id });
  return join(dir, `spec-driven-codex-${Bun.CryptoHasher.hash("sha256", key, "hex")}`);
}

export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error("unsafe hook state directory");
  }
}

export function bindCodexHooks(session: RuntimeSession, target: LocalPilot, deps: ScopeDeps): string | undefined {
  if (!pilotAllows(target, "implement") || session.parent || !sameSource(session.ref.source, LOCAL_CODEX)) return undefined;
  try {
    const { root, revision } = deps.assets;
    const { cwd } = session;
    const dir = hookDir(session.ref.id, deps.hookStateDir);
    ensurePrivateDir(dir);
    const scope: HookScope = { root, revision, cwd, spec: target.spec };
    const joined = readLocalPlans(cwd, deps, new Date(deps.now())).joined(target.spec);
    if (joined) sessionPlanMemory("local", dir).show(target.spec, planShapeOf(joined));
    writeAtomically(join(dir, SCOPE), JSON.stringify(scope));
    return `Local edit feedback scoped to this thread. ${EXPLICIT_CHECKS}`;
  } catch {
    return `Could not register Codex edit feedback. ${EXPLICIT_CHECKS}`;
  }
}

export function readScope(dir: string, root: string, cwd: string): HookScope | undefined {
  const raw = parseJson(readTextIfExists(join(dir, SCOPE)) ?? "");
  if (!isRecord(raw) || raw.root !== root || typeof raw.cwd !== "string" || typeof raw.spec !== "string"
    || typeof raw.revision !== "string" || realpathSync(cwd) !== raw.cwd) return undefined;
  return { root, cwd: raw.cwd, spec: raw.spec, revision: raw.revision };
}

export function endScope(dir: string, root: string, cwd: string): void {
  if (readTextIfExists(join(dir, SCOPE)) && !readScope(dir, root, cwd)) return;
  const remove = (kind: string, ext = "json") => rmSync(sessionStateFile(kind, "local", { dir, ext }), { force: true });
  rmSync(join(dir, SCOPE), { force: true });
  remove("recall", "txt");
  remove("plan");
  remove("context-budget");
  remove("spec-writes", "jsonl");
  remove("unsaved-spoken");
  remove("events");
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}
