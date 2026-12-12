import { isDeepStrictEqual } from "node:util";
import { sameHolder } from "../../claims/remote-payload";
import { readOriginClaims, readRemoteClaimDocuments } from "../../claims/remote-read";
import { systemAsyncRunner, systemRunner, type AsyncRunner } from "../../core/run";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readClaudeInstallation } from "../claude/installation";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { CandidateAssets } from "./candidate";
import type { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";
import { peerEntry } from "./peer-selection-proof";
import type { WriterSelectionSession } from "./writer-selection";

type Native = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];
const verified = new WeakMap<WriterSelectionSession, string>();

export function verifiedClaudePeer(row: WriterSelectionSession) {
  const selectionId = verified.get(row);
  verified.delete(row);
  return selectionId;
}

export async function claudePeers(cwd: string, codex: CandidateAssets, native: Native, signal: AbortSignal,
  marketplace: AsyncRunner = systemAsyncRunner) {
  const sessions: WriterSelectionSession[] = [];
  if (!native.initial.sessions.some(row => sameSource(row.ref.source, CLAUDE_CODE_SOURCE))) return sessions;
  const workspace = await native.refreshWorkspace();
  if (!workspace.ok || signal.aborted) return;
  const { claudeProcesses, snapshot } = workspace.value;
  if (!isDeepStrictEqual(claudeProcesses, native.initialClaudeProcesses)) return;
  const claims = await readRemoteClaimDocuments(cwd, { read: readOriginClaims(systemRunner), legacySource: () => CLAUDE_CODE_SOURCE });
  if (!claims.ok || signal.aborted) return;
  for (const peer of snapshot.sessions) {
    const { ref } = peer;
    if (peer.cwd === cwd || !sameSource(ref.source, CLAUDE_CODE_SOURCE)) continue;
    const owned = claims.value.filter(c => sameSession(c.document.claim.ref, ref) && sameHolder(c.holder, native.holder));
    if (!owned.length) continue;
    const process = claudeProcesses.get(sessionKey(ref));
    if (!process || owned.length !== 1 || owned[0]!.document.claim.workspace !== peer.cwd) return;
    const installed = await readClaudeInstallation(peer.cwd, marketplace, signal);
    if (!installed.ok || installed.value.revision !== codex.revision || signal.aborted) return;
    const pair = installedPair({ cwd, runtime: "codex", revision: codex.revision, codexRoot: codex.root, claudeRoot: installed.value.root });
    if (!pair.ok) return;
    const id = peerEntry(cwd, peer, native.holder, owned[0]!, pair.value, { kind: "claude-entry", ...process });
    if (!id || signal.aborted) return;
    const row: WriterSelectionSession = { ref, cwd: peer.cwd, receipts: [{
      kind: "claude-entry", ref, cwd: peer.cwd, assetsAtLoad: pair.value[0]!.candidate,
    }] };
    verified.set(row, id);
    sessions.push(row);
  }
  return sessions;
}
