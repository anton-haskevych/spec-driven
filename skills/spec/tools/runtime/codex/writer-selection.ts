import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { verifiedIdleLauncher } from "../../launch/interactive-request-approval";
import { checkoutPath, terminalWord } from "../../launch/request";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSession, sameSource } from "../identity";
import type { SessionRef, SourceRef } from "../sessions";
import type { CandidateAssets } from "./candidate";
import { ALIASES } from "./invocation";
import { verifiedClaudePeer } from "./peer-selection";
import type { WriterSourceEvidence } from "./writer-pair";

type Header = Omit<WriterSourceEvidence, "installations" | "sessions">;
type Loaded = NonNullable<ReturnType<typeof selection>>;
type Session = { ref: SessionRef; cwd: string; loaded: Loaded[] | "not-participating" };
type Selections = Header & { sessions: Session[] };
type Receipt = { ref: SessionRef; cwd: string; assetsAtLoad: CandidateAssets } & (
  | { kind: "claude-init"; init: unknown }
  | { kind: "claude-entry" }
  | { kind: "codex-skill"; params: unknown; result: unknown }
  | { kind: "codex-skill"; observed: {
      threadId: string; cwd: string; turnId: string; messageId: string; skill: unknown;
      restartReply?: { turnId: string; messageId: string; questionId: string };
    } }
);

export interface WriterSelectionSession {
  ref: SessionRef;
  cwd: string;
  active?: { kind: "claude-init"; uuid: string } | { kind: "codex-skill"; turn: unknown };
  receipts: readonly Receipt[];
}

type Observation = Header & { sessions: readonly WriterSelectionSession[] };

// A resume can reuse a session ID after changing packages. Never reconstruct the load pin from today's catalog.
export interface WriterSelectionPort {
  revision: string;
  read(cwd: string, source: SourceRef, signal: AbortSignal): Promise<Result<Observation>>;
}

const UNKNOWN = { ok: false, reason: "cannot verify live writer selection metadata" } as const;
const SKILLS = new Map([["skills/spec/SKILL.md", "spec"]]);
for (const [path, mode] of ALIASES) SKILLS.set(path, "spec-" + mode);

function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

function absolutePath(value: unknown): value is string {
  return typeof value === "string" && value.length <= 4096 && checkoutPath(value);
}

function claudeInit(row: WriterSelectionSession, event: unknown, assets: CandidateAssets) {
  const { active, ref, cwd } = row;
  if (active?.kind !== "claude-init" || !token(active.uuid) || !isRecord(event)
    || event.type !== "system" || event.subtype !== "init" || event.uuid !== active.uuid
    || event.session_id !== ref.id || event.cwd !== cwd || !Array.isArray(event.plugins) || event.plugins.length > 400) return;
  let selected = false;
  for (const plugin of event.plugins) {
    if (!isRecord(plugin) || !token(plugin.name) || !token(plugin.source)) return;
    if (plugin.name !== "spec-driven" && !plugin.source.startsWith("spec-driven@") && plugin.path !== assets.root) continue;
    if (selected || plugin.name !== "spec-driven" || plugin.source !== "spec-driven@spec-driven-marketplace"
      || plugin.path !== assets.root || plugin.version !== assets.version) return;
    selected = true;
  }
  if (selected) return { selectionId: active.uuid, path: assets.root };
}

export function selectedSkill(input: unknown, root: string) {
  if (!Array.isArray(input) || input.length > 32) return;
  let path: string | undefined;
  for (const item of input) {
    if (!isRecord(item)) return;
    if (item.type === "text" && typeof item.text === "string") continue;
    if (path || item.type !== "skill" || !token(item.name) || !absolutePath(item.path)) return;
    for (const [file, name] of SKILLS) {
      if (item.path === join(root, file) && (item.name === name || item.name === "spec-driven:" + name)) path = item.path;
    }
    if (!path) return;
  }
  return path;
}

function codexTurn(row: WriterSelectionSession, receipt: Extract<Receipt, { kind: "codex-skill" }>) {
  const { active, ref, cwd } = row;
  if (active?.kind !== "codex-skill" || !isRecord(active.turn) || !token(active.turn.id)
    || active.turn.status !== "inProgress" || "init" in receipt) return;
  const { root } = receipt.assetsAtLoad;
  if ("observed" in receipt) {
    const event = receipt.observed;
    if ("params" in receipt || "result" in receipt || !event || event.threadId !== ref.id || event.cwd !== cwd
      || !token(event.turnId) || !token(event.messageId)) return;
    if ("restartReply" in event) {
      const reply = event.restartReply;
      if (!reply || reply.turnId !== active.turn.id || reply.turnId === event.turnId
        || !token(reply.messageId) || !token(reply.questionId)
        || new Set([event.messageId, reply.messageId, reply.questionId]).size !== 3) return;
    } else if (event.turnId !== active.turn.id) return;
    const path = selectedSkill([event.skill], root);
    if (path) return { selectionId: active.turn.id, path };
    return;
  }
  const { params, result } = receipt;
  if (!isRecord(result) || !isRecord(result.turn)
    || result.turn.id !== active.turn.id || result.turn.status !== "inProgress" || !isRecord(params)
    || params.threadId !== ref.id || (params.cwd !== undefined && params.cwd !== cwd)) return;
  const path = selectedSkill(params.input, root);
  if (path) return { selectionId: active.turn.id, path };
}

function selection(row: WriterSelectionSession, revision: string) {
  if (!Array.isArray(row.receipts) || row.receipts.length !== 1) return;
  const receipt: Receipt | undefined = row.receipts[0];
  if (!receipt?.ref?.source || !sameSession(row.ref, receipt.ref) || row.cwd !== receipt.cwd) return;
  const { assetsAtLoad: assets, kind } = receipt;
  if (!assets || !absolutePath(assets.root) || !token(assets.version) || assets.revision !== revision) return;
  if (kind === "claude-entry") {
    const id = verifiedClaudePeer(row);
    if (token(id) && sameSource(row.ref.source, CLAUDE_CODE_SOURCE))
      return { kind, selectionId: id, path: assets.root, revisionAtLoad: assets.revision };
    return;
  }
  const match = kind === "claude-init" && row.ref.source.runtime === "claude"
    && !("observed" in receipt || "params" in receipt || "result" in receipt)
    ? claudeInit(row, receipt.init, assets)
    : kind === "codex-skill" && row.ref.source.runtime === "codex"
      ? codexTurn(row, receipt) : undefined;
  if (match) return { kind, ...match, revisionAtLoad: assets.revision };
}

async function observe(cwd: string, source: SourceRef, port: WriterSelectionPort, signal: AbortSignal): Promise<Result<Selections>> {
  const { revision } = port;
  if (signal.aborted || !absolutePath(cwd) || !/^sha256:[a-f0-9]{64}$/.test(revision)
    || !(sameSource(source, LOCAL_CODEX) || sameSource(source, CLAUDE_CODE_SOURCE))) return UNKNOWN;
  const result = await port.read(cwd, { ...source }, signal);
  if (!result.ok || signal.aborted) return UNKNOWN;
  const snapshot = result.value;
  if (!sameSource(snapshot.source, source) || snapshot.cwd !== cwd || snapshot.state !== "complete"
    || !Array.isArray(snapshot.sessions) || snapshot.sessions.length > 400) return UNKNOWN;
  const seen = new Set<string>();
  const selections = new Set<string>();
  const sessions: Session[] = [];
  for (const row of snapshot.sessions) {
    const { id } = row.ref;
    if (!sameSource(row.ref.source, source) || !token(id) || seen.has(id) || !absolutePath(row.cwd)) return UNKNOWN;
    seen.add(id);
    if (verifiedIdleLauncher(row, cwd, revision, snapshot.sessions)) {
      sessions.push({ ref: { source, id }, cwd: row.cwd, loaded: "not-participating" });
      continue;
    }
    const loaded = selection(row, revision);
    if (loaded && selections.has(loaded.selectionId)) return UNKNOWN;
    if (loaded) selections.add(loaded.selectionId);
    sessions.push({ ref: { source, id }, cwd: row.cwd, loaded: loaded ? [loaded] : [] });
  }
  return { ok: true, value: { source, cwd, state: "complete", sessions } };
}

export function writerSelectionReader(input: WriterSelectionPort) {
  const port = { revision: input.revision, read: input.read.bind(input) };
  return async (cwd: string, source: SourceRef, cancel: AbortSignal): Promise<Result<Selections>> => {
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(5_000)]);
    const expired = Promise.withResolvers<typeof UNKNOWN>();
    const abort = () => expired.resolve(UNKNOWN);
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([observe(cwd, { runtime: source.runtime, key: source.key }, port, signal), expired.promise]);
    } catch {
      return UNKNOWN;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
}
