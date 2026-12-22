import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { listSpecs } from "../../core/spec-folders";
import { defaultClaudeHome, type StartDirs } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { run } from "../../dispatch";
import type { ManagedEntryRequest } from "../codex/managed-entry";
import { validOperation } from "../codex/managed-entry-intent";
import { installedPair } from "../codex/ownership-entry";
import { sameSession } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import { resolveIdentity } from "../resolve-identity";
import type { SessionRef } from "../sessions";
import { managedClaude } from "./managed";

type BoundEntry = ManagedEntryRequest & { runtime: "claude"; expectedOwn: SessionRef };
type Managed = Omit<BoundEntry, "runtime" | "cwd">;

export type ClaudeEntry = { cwd: string; args: readonly string[] } & (
  | { kind: "ordinary"; managed?: never; confirmed?: never }
  | { kind: "managed"; managed: Managed; confirmed?: true }
);

type Selection = { kind: "ordinary"; context: string } | { kind: "managed"; request: BoundEntry };

export interface ClaudeEntryDeps {
  env: Env;
  runner: Runner;
  claudeHome: string;
  startDirs: StartDirs;
  pair: typeof installedPair;
  interpolate: typeof run;
}

function matchesRequest(request: BoundEntry, args: readonly string[], confirmed?: true): boolean {
  const { operation: op, cwd, expectedOwn } = request;
  if (!validOperation(op) || op.confirmed !== confirmed) return false;
  const specs = listSpecs(cwd);
  const parsed = parseContextRequest(args, (name) => specs.some((spec) => spec.name === name));
  if (parsed.mode !== (op.action === "execute" ? "execute" : "resume")
    || parsed.name !== op.target.spec || specs.filter(({ name }) => name === parsed.name).length !== 1
    || !parsed.hint || !isPhaseId(parsed.hint) || normalizePhaseHint(parsed.hint) !== op.target.phase) return false;
  if (op.action !== "confirm") return true;
  const { spec, phase, branch, head, defaultBranch, docs, own } = op.confirmation;
  return op.confirmation.cwd === cwd && sameSession(own, expectedOwn)
    && isDeepStrictEqual({ spec, phase, branch, head, defaultBranch, docs }, op.target);
}

async function bindCaller(request: BoundEntry, deps: ClaudeEntryDeps): Promise<Result<Selection>> {
  const { cwd, claudeRoot, expectedOwn } = request;
  const { env, claudeHome } = deps;
  if ((env.CLAUDE_PLUGIN_ROOT !== undefined && env.CLAUDE_PLUGIN_ROOT !== claudeRoot)
    || (env.CLAUDE_SKILL_DIR !== undefined && env.CLAUDE_SKILL_DIR !== join(claudeRoot, "skills/spec"))
    || (env.CLAUDE_CONFIG_DIR !== undefined && realpathSync(defaultClaudeHome(env)) !== realpathSync(claudeHome)))
    return { ok: false, reason: "Claude package, skill or session home changed" };
  const pair = deps.pair(request);
  if (!pair.ok) return pair;
  const observed = managedClaude(deps, true);
  if (!observed.ok) return observed;
  const { binding, reader } = observed.value;
  const changed = { ok: false, reason: "initiating Claude session or checkout changed" } as const;
  if (!binding) return changed;
  const own = resolveIdentity({ env, binding, sources: pair.value.map(({ source }) => source) });
  if (!own.ok) return own;
  if (!sameSession(own.value, expectedOwn)) return changed;
  const snapshot = await reader.read(new Date().toISOString());
  const session = snapshot.sessions.find(({ ref }) => sameSession(ref, own.value));
  if (session?.cwd !== cwd || session.continuation) return changed;
  return { ok: true, value: { kind: "managed", request } };
}

export async function selectClaudeEntry(input: ClaudeEntry, deps: ClaudeEntryDeps = {
  env: process.env, runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
  pair: installedPair, interpolate: run,
}): Promise<Result<Selection>> {
  try {
    const { kind, cwd, args, managed, confirmed } = structuredClone(input);
    if (deps.env.CODEX_THREAD_ID) return { ok: false, reason: "Codex requires the packaged native entry" };
    if (kind === "ordinary" && managed === undefined && confirmed === undefined) {
      const argv = ["context", ...args];
      const context = await dispatchLegacy(cwd, argv, deps.runner, () => deps.interpolate(argv, cwd), { refusal: "none" });
      return { ok: true, value: { kind, context } };
    }
    if (kind === "managed") {
      const request: BoundEntry = { ...managed, runtime: "claude", cwd };
      if (matchesRequest(request, args, confirmed)) return await bindCaller(request, deps);
    }
    return { ok: false, reason: "request an explicit matching shared spec and phase, confirming resume separately" };
  } catch (error) {
    if (input.kind === "ordinary" && error instanceof Error) return { ok: false, reason: error.message };
    return { ok: false, reason: "cannot verify Claude entry, stop and refresh the request" };
  }
}
