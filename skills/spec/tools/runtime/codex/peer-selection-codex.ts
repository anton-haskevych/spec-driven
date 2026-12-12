import { sameHolder } from "../../claims/remote-payload";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession, sameSource } from "../identity";
import type { SessionSnapshot } from "../sessions";
import type { WriterInstallation } from "../writer-contract";
import { observePeerTurn } from "./active-capture";
import type { CodexInstallationReader } from "./installation";
import { entryFile, readEntry } from "./managed-entry-intent";
import { peerEntry } from "./peer-selection-proof";
import type { WriterProjectEvidence } from "./writer-pair";

export async function codexPeers(project: WriterProjectEvidence, snapshot: SessionSnapshot,
  installations: readonly WriterInstallation[], catalog?: CodexInstallationReader) {
  const { currentPath, holder, remoteDocuments } = project;
  const assets = installations.find(i => sameSource(i.source, LOCAL_CODEX))?.candidate;
  if (!assets) return;
  const peers = [];
  for (const session of snapshot.sessions) {
    const { ref, cwd } = session;
    if (!sameSource(ref.source, LOCAL_CODEX) || cwd === currentPath) continue;
    const owned = remoteDocuments.filter(c => sameSession(c.document.claim.ref, ref) && sameHolder(c.holder, holder));
    const [remote] = owned;
    if (!remote) continue;
    if (owned.length !== 1 || remote.document.claim.workspace !== cwd || session.status !== "busy") return;
    const file = entryFile(gitAt(cwd, systemRunner), ref, remote.document.claim);
    const intent = file.ok && parseJson(readEntry(file.value) ?? "");
    if (!isRecord(intent) || (intent.mode !== "execute" && intent.mode !== "resume")) return;
    const active = await observePeerTurn({ expectedOwn: ref, cwd, revision: assets.revision }, assets.root, intent.mode === "resume", catalog);
    if (!active) return;
    const selectionId = peerEntry(currentPath, session, holder, remote, installations, { kind: "codex-entry", binding: active.binding });
    if (!selectionId || selectionId !== active.selectionId) return;
    peers.push({ cwd, ref, loaded: [{ revisionAtLoad: assets.revision, selectionId }] });
  }
  return peers;
}
