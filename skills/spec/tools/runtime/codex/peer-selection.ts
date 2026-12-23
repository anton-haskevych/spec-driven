import type { WriterSelectionSession } from "./writer-selection";

interface PeerProof {
  id: string;
  verify(signal: AbortSignal): Promise<boolean>;
}

const verified = new WeakMap<WriterSelectionSession, PeerProof>();

export function peerInstallation(row: WriterSelectionSession) {
  return verified.get(row)?.verify;
}

export function verifiedClaudePeer(row: WriterSelectionSession) {
  const selectionId = verified.get(row)?.id;
  verified.delete(row);
  return selectionId;
}

