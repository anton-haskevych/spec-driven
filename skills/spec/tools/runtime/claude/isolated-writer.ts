import { isRecord } from "../../core/frontmatter";
import { checkoutPath, terminalWord } from "../../launch/request";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import type { WriterPairPort, WriterSourceEvidence } from "../codex/writer-pair";
import type { WriterSelectionPort, WriterSelectionSession } from "../codex/writer-selection";
import { sameSession, sameSource } from "../identity";
import type { SourceRef } from "../sessions";
import { inspectClaudeSessionInstallation, type ClaudeInstallation } from "./installation";

const UNKNOWN = { ok: false, reason: "cannot verify active isolated Claude initialization" } as const;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

function inspect(row: WriterSelectionSession, cwd: string, revision: string) {
  const { active, ref, receipts } = row;
  if (row.cwd !== cwd || !sameSource(ref.source, CLAUDE_CODE_SOURCE) || !token(ref.id)
    || active?.kind !== "claude-init" || !token(active.uuid) || !UUID.test(active.uuid)
    || !Array.isArray(receipts) || receipts.length !== 1) return;
  const receipt = receipts[0];
  if (receipt?.kind !== "claude-init" || !sameSession(receipt.ref, ref) || receipt.cwd !== cwd) return;
  const { assetsAtLoad, init } = receipt;
  if (assetsAtLoad.revision !== revision || !checkoutPath(assetsAtLoad.root)
    || !isRecord(init) || init.type !== "system" || init.subtype !== "init"
    || init.uuid !== active.uuid || init.session_id !== ref.id || init.cwd !== cwd
    || !Array.isArray(init.plugins) || init.plugins.length > 400) return;
  for (const plugin of init.plugins) {
    if (!isRecord(plugin) || !token(plugin.name) || !token(plugin.source)
      || (plugin.path === assetsAtLoad.root && plugin.name !== "spec-driven")) return;
  }
  const installed = inspectClaudeSessionInstallation(cwd, {
    cwd: init.cwd, root: assetsAtLoad.root, revisionAtLoad: assetsAtLoad.revision, plugins: init.plugins,
  });
  if (!installed.ok || installed.value.version !== assetsAtLoad.version) return;
  const selection = { kind: active.kind, selectionId: active.uuid, path: assetsAtLoad.root, revisionAtLoad: revision };
  return { installation: installed.value, id: ref.id, selection };
}

async function observe(port: WriterSelectionPort, cwd: string, source: SourceRef, signal: AbortSignal) {
  const { revision } = port;
  if (signal.aborted || !sameSource(source, CLAUDE_CODE_SOURCE) || !checkoutPath(cwd)
    || !/^sha256:[a-f0-9]{64}$/.test(revision)) return UNKNOWN;
  const result = await port.read(cwd, { ...source }, signal);
  if (signal.aborted || !result.ok) return UNKNOWN;
  const snapshot = result.value;
  if (snapshot.state !== "complete" || snapshot.cwd !== cwd || !sameSource(snapshot.source, source)
    || !Array.isArray(snapshot.sessions) || !snapshot.sessions.length || snapshot.sessions.length > 400) return UNKNOWN;

  let installation: ClaudeInstallation | undefined;
  const sessions = [];
  const ids = new Set<string>();
  const inits = new Set<string>();
  for (const row of snapshot.sessions) {
    const checked = inspect(row, cwd, revision);
    if (!checked || (installation && checked.installation.root !== installation.root)) return UNKNOWN;
    installation = checked.installation;
    const { id, selection } = checked;
    const uuid = selection.selectionId.toLowerCase();
    if (ids.has(id) || inits.has(uuid)) return UNKNOWN;
    ids.add(id);
    inits.add(uuid);
    sessions.push({ ref: { source, id }, cwd, loaded: [selection] });
  }
  if (!installation || signal.aborted) return UNKNOWN;
  const value = { source, cwd, state: "complete", installations: [installation], sessions } satisfies WriterSourceEvidence;
  return { ok: true, value } as const;
}

export function isolatedClaudeWriterReader(input: WriterSelectionPort): WriterPairPort["readHost"] {
  const port = { revision: input.revision, read: input.read.bind(input) };
  return async (cwd, source, cancel) => {
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(5_000)]);
    const expired = Promise.withResolvers<typeof UNKNOWN>();
    const abort = () => expired.resolve(UNKNOWN);
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([observe(port, cwd, { ...source }, signal), expired.promise]);
    } catch {
      return UNKNOWN;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  };
}
