import { isAbsolute, join } from "node:path";
import type { Result } from "../../core/result";
import type { AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readClaudeInstallation } from "../claude/installation";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { SessionRef, SourceRef } from "../sessions";
import { readCodexInstallation, type CodexInstallationReader } from "./installation";
import { ALIASES } from "./invocation";
import type { WriterPairPort, WriterSourceEvidence } from "./writer-pair";

type Selections = Omit<WriterSourceEvidence, "installations">;
type Row = Selections["sessions"][number];

export interface WriterHostDeps {
  expectedOwn: SessionRef;
  executionPath: string;
  revision: string;
  codex: CodexInstallationReader;
  claude: AsyncRunner;
  readSelections(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<Selections>>;
}

const UNKNOWN = { ok: false, reason: "cannot verify installed writer and native session selection" } as const;
const local = (source: SourceRef) => sameSource(source, LOCAL_CODEX) || sameSource(source, CLAUDE_CODE_SOURCE);

function installationSnapshot(reader: CodexInstallationReader): CodexInstallationReader {
  const replies = new Map<string, Result<unknown>>();
  return {
    get source() { return reader.source; },
    async request(method, params, signal) {
      const cached = replies.get(method);
      if (cached) return cached;
      const reply = structuredClone(await reader.request(method, params, signal));
      replies.set(method, reply);
      return reply;
    },
  };
}

function singleLoad(loaded: Row["loaded"]) {
  if (loaded !== "not-participating" && loaded.length === 1 && Array.isArray(loaded)) return loaded[0];
}

async function observe(cwd: string, source: SourceRef, signal: AbortSignal, deps: WriterHostDeps):
  Promise<Result<WriterSourceEvidence>> {
  const { expectedOwn, executionPath, revision, claude } = deps;
  if (signal.aborted || !local(source) || !local(expectedOwn.source) || !expectedOwn.id
    || !isAbsolute(executionPath) || !/^sha256:[0-9a-f]{64}$/.test(revision)) return UNKNOWN;
  const caller = sameSource(source, expectedOwn.source);
  const result = await deps.readSelections(cwd, { ...source }, signal);
  if (signal.aborted || !result.ok) return UNKNOWN;
  const receipts = structuredClone(result.value);
  if (receipts.state !== "complete" || receipts.cwd !== cwd || !sameSource(receipts.source, source)
    || !Array.isArray(receipts.sessions) || receipts.sessions.length > 400) return UNKNOWN;

  const skillPath = caller && source.runtime === "codex" ? executionPath : undefined;
  const codex = installationSnapshot(deps.codex);
  const installation = source.runtime === "codex"
    ? await readCodexInstallation({ source, cwd, revision, skillPath }, codex, signal)
    : await readClaudeInstallation(cwd, claude, signal);
  if (!installation.ok || installation.value.revision !== revision || signal.aborted) return UNKNOWN;
  const { root, id } = installation.value;
  const canonical = join(root, "skills/spec/SKILL.md");
  const aliases = new Set([...ALIASES.keys()].map(file => join(root, file)));
  const enabled = new Map<string, boolean>([[canonical, true]]);
  if (skillPath) enabled.set(skillPath, true);

  async function verified(selection: ReturnType<typeof singleLoad>) {
    if (!selection || selection.revisionAtLoad !== revision) return false;
    const { path, kind } = selection;
    if (source.runtime === "claude") return (kind === "claude-init" || (!caller && kind === "claude-entry")) && path === root;
    if (kind !== "codex-skill" || (path !== canonical && !aliases.has(path))) return false;
    if (!enabled.has(path)) {
      const check = await readCodexInstallation({ source, cwd, revision, skillPath: path }, codex, signal);
      enabled.set(path, check.ok && check.value.root === root && check.value.id === id);
    }
    return enabled.get(path);
  }

  const seen = new Set<string>();
  const sessions: Row[] = [];
  for (const { ref, cwd: dir, loaded } of receipts.sessions) {
    const key = sessionKey(ref);
    if (signal.aborted || !sameSource(ref.source, source) || !ref.id || ref.id.trim() !== ref.id
      || !isAbsolute(dir) || seen.has(key)) return UNKNOWN;
    seen.add(key);
    const selection = singleLoad(loaded);
    const valid = await verified(selection);
    if (sameSession(ref, expectedOwn) && (!valid || dir !== cwd || selection?.path !== executionPath)) return UNKNOWN;
    sessions.push({ ref, cwd: dir, loaded: valid || loaded === "not-participating" ? loaded : [] });
  }
  if (signal.aborted || (caller && !seen.has(sessionKey(expectedOwn)))) return UNKNOWN;
  return { ok: true, value: { source, cwd, state: "complete", installations: [installation.value], sessions } };
}

export function writerHostReader(input: WriterHostDeps): WriterPairPort["readHost"] {
  const deps = { ...input, expectedOwn: structuredClone(input.expectedOwn) };
  return async (cwd, source, signal) => {
    const expired = Promise.withResolvers<typeof UNKNOWN>();
    const abort = () => expired.resolve(UNKNOWN);
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([observe(cwd, { ...source }, signal, deps), expired.promise]);
    } catch {
      return UNKNOWN;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
}
