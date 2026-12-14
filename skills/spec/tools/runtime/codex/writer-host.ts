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
import type { ProjectWriterPort, WriterPairPort, WriterSourceEvidence } from "./writer-pair";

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

function checkedSelections(receipts: Selections, deps: Omit<WriterHostDeps, "codex">): Selections | undefined {
  const { source, cwd } = receipts;
  const { expectedOwn, executionPath, revision } = deps;
  const seen = new Set<string>();
  const sessions: Row[] = [];
  for (const { ref, cwd: dir, loaded } of receipts.sessions) {
    const key = sessionKey(ref);
    if (!sameSource(ref.source, source) || !ref.id || ref.id.trim() !== ref.id
      || !isAbsolute(dir) || seen.has(key)) return;
    seen.add(key);
    const selection = singleLoad(loaded);
    const current = selection?.revisionAtLoad === revision && isAbsolute(selection.path)
      && (source.runtime === "codex" ? selection.kind === "codex-skill"
        : selection.kind === "claude-init" || (selection.kind === "claude-entry" && !sameSource(source, expectedOwn.source)));
    if (sameSession(ref, expectedOwn) && (!current || dir !== cwd || selection.path !== executionPath)) return;
    sessions.push({ ref, cwd: dir, loaded: current || loaded === "not-participating" ? loaded : [] });
  }
  if (sameSource(source, expectedOwn.source) && !seen.has(sessionKey(expectedOwn))) return;
  return { cwd, source, state: "complete", sessions };
}

async function installed(receipts: Selections, deps: WriterHostDeps, signal: AbortSignal): Promise<Result<WriterSourceEvidence>> {
  if (signal.aborted) return UNKNOWN;
  const { cwd, source } = receipts;
  const { expectedOwn, executionPath, revision, claude } = deps;
  const caller = sameSource(source, expectedOwn.source);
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
    if (!selection) return false;
    const { path } = selection;
    if (source.runtime === "claude") return path === root;
    if (path !== canonical && !aliases.has(path)) return false;
    if (!enabled.has(path)) {
      const check = await readCodexInstallation({ source, cwd, revision, skillPath: path }, codex, signal);
      enabled.set(path, check.ok && check.value.root === root && check.value.id === id);
    }
    return enabled.get(path);
  }

  const sessions: Row[] = [];
  for (const { ref, cwd: dir, loaded } of receipts.sessions) {
    if (signal.aborted) return UNKNOWN;
    const valid = await verified(singleLoad(loaded));
    if (sameSession(ref, expectedOwn) && !valid) return UNKNOWN;
    sessions.push({ ref, cwd: dir, loaded: valid || loaded === "not-participating" ? loaded : [] });
  }
  if (signal.aborted) return UNKNOWN;
  return { ok: true, value: { source, cwd, state: "complete", installations: [installation.value], sessions } };
}

type InstallationRead = (reader: CodexInstallationReader) => Promise<Result<WriterSourceEvidence>>;
type Catalog = (read: InstallationRead) => ReturnType<InstallationRead>;
export type PreparedReader = WriterPairPort["readHost"] & Pick<ProjectWriterPort, "prepareHost">;

export function writerHostReader(input: Omit<WriterHostDeps, "codex"> & { codex: CodexInstallationReader | Catalog }) {
  const deps = { ...input, expectedOwn: structuredClone(input.expectedOwn) };
  const catalogsBound = () => typeof deps.claude?.run === "function" && (typeof deps.codex === "function"
    || (typeof deps.codex?.request === "function" && sameSource(deps.codex.source, LOCAL_CODEX)));
  const prepareHost: ProjectWriterPort["prepareHost"] = async (cwd, requested, signal) => {
    const { expectedOwn, executionPath, revision } = deps;
    const source = { ...requested };
    if (signal.aborted || !catalogsBound() || !local(source) || !local(expectedOwn.source) || !expectedOwn.id
      || !isAbsolute(executionPath) || !/^sha256:[0-9a-f]{64}$/.test(revision)) return UNKNOWN;
    const result = await deps.readSelections(cwd, { ...source }, signal);
    if (signal.aborted || !result.ok) return UNKNOWN;
    const raw = structuredClone(result.value);
    if (raw.state !== "complete" || raw.cwd !== cwd || !sameSource(raw.source, source)
      || !Array.isArray(raw.sessions) || raw.sessions.length > 400) return UNKNOWN;
    const receipts = checkedSelections(raw, deps);
    if (!receipts) return UNKNOWN;
    let used = false;
    return { ok: true, value: {
      own: structuredClone(expectedOwn), selections: structuredClone(receipts),
      async readInstallation() {
        if (used || signal.aborted || !catalogsBound()) return UNKNOWN;
        used = true;
        const read: InstallationRead = codex => installed(receipts, { ...deps, codex }, signal);
        return typeof deps.codex === "function" ? deps.codex(read) : read(deps.codex);
      },
    } };
  };
  return preparedReader(prepareHost);
}

export function preparedReader(prepareHost: ProjectWriterPort["prepareHost"]): PreparedReader {
  const read: WriterPairPort["readHost"] = async (cwd, source, signal) => {
    const expired = Promise.withResolvers<typeof UNKNOWN>();
    const abort = () => expired.resolve(UNKNOWN);
    signal.addEventListener("abort", abort, { once: true });
    try {
      const ready = await Promise.race([prepareHost(cwd, source, signal), expired.promise]);
      if (!ready.ok || signal.aborted) return UNKNOWN;
      return await Promise.race([ready.value.readInstallation(), expired.promise]);
    } catch {
      return UNKNOWN;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
  return Object.assign(read, { prepareHost });
}

export function afterInstallation(reader: PreparedReader,
  check: (host: WriterSourceEvidence, signal: AbortSignal) => Promise<Result<WriterSourceEvidence>>) {
  return preparedReader(async (cwd, source, signal) => {
    const prepared = await reader.prepareHost(cwd, source, signal);
    if (!prepared.ok || signal.aborted) return UNKNOWN;
    return { ok: true, value: {
      ...prepared.value,
      async readInstallation() {
        const result = await prepared.value.readInstallation();
        return result.ok && !signal.aborted ? check(result.value, signal) : UNKNOWN;
      },
    } };
  });
}
