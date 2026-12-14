import { isDeepStrictEqual } from "node:util";
import { sameHolder } from "../../claims/remote-payload";
import { readOriginClaims, readRemoteClaimDocuments } from "../../claims/remote-read";
import { systemAsyncRunner, systemRunner, type AsyncRunner } from "../../core/run";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readClaudeInstallation } from "../claude/installation";
import { sameSession, sameSource, sessionKey } from "../identity";
import type { CandidateAssets } from "./candidate";
import type { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { peerEntry } from "./peer-selection-proof";
import type { WriterSelectionSession } from "./writer-selection";

type Native = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];
interface PeerProof {
  id: string;
  verify(signal: AbortSignal): Promise<boolean>;
}

const verified = new WeakMap<WriterSelectionSession, PeerProof>();

export function peerInstallation(row: WriterSelectionSession) {
  return verified.get(row)?.verify;
}

// peerEntry verifies the entire saved floor against the active entry. The catalog must still match it.
function savedPair(cwd: string, peer: string, codex: CandidateAssets) {
  const common = gitCommonDir(gitAt(peer, systemRunner));
  if (!common.ok) return;
  const floor = parseJson(readEntry(stateDirIn(common.value, "writer-floor.json")) ?? "");
  if (!isRecord(floor) || !Array.isArray(floor.installations)) return;
  const saved = floor.installations[0];
  if (!isRecord(saved) || !isRecord(saved.candidate) || typeof saved.candidate.root !== "string") return;
  const pair = installedPair({ cwd, runtime: "codex", revision: codex.revision, codexRoot: codex.root, claudeRoot: saved.candidate.root });
  if (pair.ok && isDeepStrictEqual(pair.value, floor.installations)) return pair.value;
}

export function verifiedClaudePeer(row: WriterSelectionSession) {
  const selectionId = verified.get(row)?.id;
  verified.delete(row);
  return selectionId;
}

export async function claudePeers(cwd: string, codex: CandidateAssets, native: Native, signal: AbortSignal,
  marketplace: AsyncRunner = systemAsyncRunner) {
  const sessions: WriterSelectionSession[] = [];
  if (signal.aborted || !native.initial.coverage.some(row => sameSource(row.source, CLAUDE_CODE_SOURCE) && row.state === "complete")) return;
  if (!native.initial.sessions.some(row => sameSource(row.ref.source, CLAUDE_CODE_SOURCE))) return sessions;
  const workspace = await native.refreshWorkspace();
  if (!workspace.ok || signal.aborted) return;
  const { claudeProcesses, snapshot } = workspace.value;
  if (!snapshot.coverage.some(row => sameSource(row.source, CLAUDE_CODE_SOURCE) && row.state === "complete")
    || !isDeepStrictEqual(claudeProcesses, native.initialClaudeProcesses)) return;
  const claims = await readRemoteClaimDocuments(cwd, { read: readOriginClaims(systemRunner), legacySource: () => CLAUDE_CODE_SOURCE });
  if (!claims.ok || signal.aborted) return;
  for (const peer of snapshot.sessions) {
    const { ref } = peer;
    if (peer.cwd === cwd || !sameSource(ref.source, CLAUDE_CODE_SOURCE)) continue;
    const owned = claims.value.filter(c => sameSession(c.document.claim.ref, ref) && sameHolder(c.holder, native.holder));
    if (!owned.length) continue;
    const process = claudeProcesses.get(sessionKey(ref));
    if (!process || owned.length !== 1 || owned[0]!.document.claim.workspace !== peer.cwd) return;
    const pair = savedPair(cwd, peer.cwd, codex);
    if (!pair || signal.aborted) return;
    const instance = { kind: "claude-entry", ...process } as const;
    const current = () => peerEntry(cwd, peer, native.holder, owned[0]!, pair, instance);
    const id = current();
    if (!id || signal.aborted) return;
    const candidate = pair[0]!.candidate;
    const row: WriterSelectionSession = { ref, cwd: peer.cwd, receipts: [{
      kind: "claude-entry", ref, cwd: peer.cwd, assetsAtLoad: candidate,
    }] };
    verified.set(row, { id, async verify(cancel) {
      if (cancel.aborted || current() !== id) return false;
      const result = await readClaudeInstallation(peer.cwd, marketplace, cancel);
      return result.ok && !cancel.aborted && result.value.revision === candidate.revision
        && result.value.root === candidate.root && result.value.version === candidate.version && current() === id;
    } });
    sessions.push(row);
  }
  return sessions;
}
