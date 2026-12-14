import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import type { SessionRef } from "../sessions";
import { codexSession } from "./decode";
import { ALIASES } from "./invocation";
import type { ManagedEntryRequest } from "./managed-entry";
import { validOperation, type EntryOperation } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";
import { installedPair } from "./ownership-entry";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import type { ProbeRpc } from "./probe-rpc";

type Operation = EntryOperation & { orientationTurn?: string };
type Start = ManagedEntryRequest & { runtime: "codex"; expectedOwn: SessionRef; operation: Operation };

export interface CodexSharedRequest {
  cwd: string;
  args: readonly string[];
  managed: Omit<Start, "cwd" | "runtime">;
}

interface Deps {
  env: Env;
  runner: AsyncRunner;
  connect: typeof connectPickup;
}

const invalid = { ok: false, reason: "verify the loaded Codex skill, revision and exact shared execute or resume request" } as const;
const inactive = { ok: false, reason: "verify the initiating Codex root, checkout and active turn" } as const;
const repeat = { ok: false, reason: "repeat orientation and confirm this phase in a separate turn" } as const;

function matchesRequest({ args, managed, cwd }: CodexSharedRequest): boolean {
  const { operation, codexRoot, revision, expectedOwn } = managed;
  if (!validOperation(operation)) return false;
  const { values, tokens } = parseArgs({ args: [...args], tokens: true, options: {
    skill: { type: "string" }, revision: { type: "string" }, request: { type: "string" }, confirmed: { type: "boolean" },
  } });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || seen.has(token.name)) return false;
    seen.add(token.name);
  }
  const { skill, request, confirmed } = values;
  if (!skill || !request || values.revision !== revision || confirmed !== operation.confirmed) return false;
  const { target, action, orientationTurn } = operation;
  const mode = action === "execute" ? "execute" : "resume";
  const canonical = skill === join(codexRoot, "skills/spec/SKILL.md");
  if (!canonical && ![...ALIASES].some(([path, alias]) => alias === mode && skill === join(codexRoot, path))) return false;
  const parsed = parseContextRequest(canonical ? [request] : [mode, request], (name) => name === target.spec);
  if (!SPEC_NAME.test(target.spec) || parsed.mode !== mode || parsed.name !== target.spec) return false;
  const inferred = activeOrientation();
  if (inferred) {
    if (parsed.hint || request !== inferred.request || inferred.executionPath !== skill || inferred.revision !== revision
      || !sameSession(inferred.own, expectedOwn) || inferred.cwd !== cwd || inferred.target.mode !== mode
      || inferred.target.spec !== target.spec || inferred.target.phase !== target.phase
      || inferred.stage !== (action === "confirm" ? "reply" : "question")) return false;
  } else if (!parsed.hint || !isPhaseId(parsed.hint) || normalizePhaseHint(parsed.hint) !== target.phase) return false;
  if (action !== "confirm") return orientationTurn === undefined;
  const { own, cwd: original, originKey, main, recordHead, holder, plan, ...prior } = operation.confirmation;
  return !!orientationTurn && orientationTurn.trim() === orientationTurn && original === cwd
    && sameSession(own, expectedOwn) && isDeepStrictEqual(prior, target);
}

async function bindTurn(rpc: ProbeRpc, start: Start): Promise<Result<Start>> {
  const { expectedOwn: { id: threadId }, cwd, operation } = start;
  const thread = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!thread.ok) return thread;
  const root = isRecord(thread.value) && isRecord(thread.value.thread) ? thread.value.thread : undefined;
  if (!root || root.parentThreadId !== null || root.forkedFromId !== null || root.attachedToThreadId != null
    || root.threadSource === "subagent" || (isRecord(root.source) && root.source.subAgent !== undefined)) return inactive;
  const current = codexSession(thread.value, threadId, LOCAL_CODEX, new Date().toISOString());
  if (!current.ok || current.value.cwd !== cwd || current.value.status !== "busy"
    || current.value.attention === "error") return inactive;

  const limit = operation.action === "confirm" ? 20 : 1;
  const page = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit });
  if (!page.ok) return page;
  if (!isRecord(page.value) || !Array.isArray(page.value.data) || page.value.data.length > limit) return inactive;
  const [active, ...past] = page.value.data;
  if (!isRecord(active) || active.status !== "inProgress" || typeof active.id !== "string"
    || !active.id || active.id.trim() !== active.id) return inactive;
  if (operation.action === "resume") {
    return { ok: true, value: { ...start, operation: { ...operation, orientationTurn: active.id } } };
  }
  if (operation.action === "confirm") {
    const seen = new Set([active.id]);
    for (const turn of past) {
      if (!isRecord(turn) || typeof turn.id !== "string" || !turn.id || seen.has(turn.id)
        || (turn.status !== "completed" && turn.status !== "failed" && turn.status !== "interrupted")) return repeat;
      if (turn.id === operation.orientationTurn && turn.status !== "completed") return repeat;
      seen.add(turn.id);
    }
    if (!operation.orientationTurn || operation.orientationTurn === active.id || !seen.has(operation.orientationTurn)) return repeat;
  }
  return { ok: true, value: start };
}

export async function selectCodexSharedRequest(input: CodexSharedRequest, deps: Deps = {
  env: process.env, runner: systemAsyncRunner, connect: connectPickup,
}): Promise<Result<Start>> {
  try {
    const request = structuredClone(input);
    if (!matchesRequest(request)) return invalid;
    const { cwd, managed: { codexRoot, claudeRoot, revision, expectedOwn, operation } } = request;
    const identity = () => resolveIdentity({ env: deps.env, sources: [LOCAL_CODEX] });
    const own = identity();
    if (!own.ok) return own;
    if (deps.env.CODEX_HOME || !sameSession(own.value, expectedOwn)) return inactive;
    const start: Start = { cwd, codexRoot, claudeRoot, revision, operation, runtime: "codex", expectedOwn: own.value };
    const pair = installedPair(start);
    if (!pair.ok) return pair;
    const daemon = await localDaemon(deps.runner);
    if (!daemon.ok) return daemon;
    const rpc = await deps.connect(daemon.value.socketPath);
    if (!rpc.ok) return rpc;
    try {
      const selected = await bindTurn(rpc.value, start);
      const latest = identity();
      return !deps.env.CODEX_HOME && latest.ok && sameSession(latest.value, expectedOwn) ? selected : inactive;
    } finally { rpc.value.close(); }
  } catch { return invalid; }
}
