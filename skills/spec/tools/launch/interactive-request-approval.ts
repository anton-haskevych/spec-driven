import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { readClaimDocuments } from "../claims/read-documents";
import { sameHolder, type Holder } from "../claims/remote-payload";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import { isRecord } from "../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { observePeerTurn } from "../runtime/codex/active-capture";
import type { CodexInstallationReader } from "../runtime/codex/installation";
import { receiverHistory } from "../runtime/codex/interactive-receiver-history";
import { readProofFile } from "../runtime/codex/launch-witness";
import { socketInstance, writerInstance } from "../runtime/codex/writer-instance";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { InteractiveTarget } from "./interactive";
import type { interactiveHost } from "./interactive-request-host";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { menuDigest, numberedHost, numberedTurn } from "./numbered-choice";
import { readSelectedIntent, selectedPeers, selectionKey } from "./selected-attempt";
import { checkoutPath, terminalWord } from "./request";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
const digest = (data: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(data), "hex");
export const executionFile = (common: string, id: string) => join(common, "spec-driven-interactive-execute-" + id + ".json");
export const answer = "Yes, launch";
const idle = new WeakMap<WriterSelectionSession, { receiver: WriterSelectionSession; pin: string }>();

export function verifiedIdleLauncher(row: WriterSelectionSession, cwd: string, revision: string, sessions: readonly WriterSelectionSession[]) {
  const verified = idle.get(row);
  idle.delete(row);
  return !!verified && sessions.includes(verified.receiver) && verified.pin === digest([row, cwd, revision, verified.receiver]);
}

export function proposal(snapshot: unknown, target: InteractiveTarget, terminal?: readonly string[]) {
  const { spec, phase, cwd, branch, commit, installation } = target;
  const key = digest([snapshot, target, terminal]).slice(0, 32);
  if (target.mode === "babysit") return [
    "Launch " + installation.source.runtime + " to watch PR #" + target.prNumber + " for " + spec + " group " + target.group
      + " in " + JSON.stringify(cwd) + (target.hold ? " and hold for review?" : " in auto mode?"),
    "Branch " + branch + " at " + commit + ". Installed spec-driven " + installation.version + ".",
    target.hold ? "Verify delivery only. No claim, fixes, publication or merge."
      : "Launch only. Merge requires separate approval for this delivery and head.",
    "Launch check " + key + '. Reply exactly "' + answer + '" to open this session.',
  ].join("\n\n");
  return [
    "Launch " + installation.source.runtime + " to execute " + spec + " phase " + phase + " in " + JSON.stringify(cwd) + "?",
    "Branch " + branch + " at " + commit + ". Installed spec-driven " + installation.version + ".",
    installation.source.runtime === "codex" ? "After verification, the receiving session will claim this phase on origin and start work."
      : "Claude will start with a unique session ID. Confirming delivery grants no permission to claim this phase.",
    "Launch check " + key + '. Reply exactly "' + answer + '" to open this session.',
  ].join("\n\n");
}

export async function registerExecution(host: Host, request: string, attempt: PendingInteractiveLaunch, receiver: string) {
  const { capture, snapshot } = host;
  const launcher = capture.peerBinding;
  if (attempt.target.mode !== "execute" || !attempt.observed || !launcher || !capture.matchesRequest(request) || !capture.matchesAnswer(answer)
    || !capture.matchesQuestion(proposal(snapshot, attempt.target)) || !(await capture.refresh()).ok) return false;
  const data = { request, snapshot, receiver, launcher };
  const text = JSON.stringify({ ...data, key: digest([data, attempt]) });
  return createExclusive(executionFile(snapshot.common, attempt.id), text, crypto.randomUUID());
}

export function delivered(common: string, cwd: string, own: SessionRef) {
  const launches = pendingInteractiveLaunches(stateDirIn(common));
  if (!launches.ok) return;
  const matching = launches.value.filter(({ target, observed }) => observed && sameSession(observed.ref, own)
    && target.cwd === cwd && target.mode === "execute" && isDeepStrictEqual(target.installation.source, LOCAL_CODEX));
  if (matching.length === 1) return matching[0];
}

export function executionApproval(common: string, own: SessionRef, holder: Holder, originKey: string,
  attempt: PendingInteractiveLaunch, catalog?: CodexInstallationReader, continuation = false) {
  const { target, observed } = attempt;
  const path = executionFile(common, attempt.id);
  const text = readProofFile(path);
  const saved = text && parseJson(text);
  if (!observed || !sameSession(observed.ref, own) || !isRecord(saved) || !isRecord(saved.snapshot)) return;
  const { request, snapshot, receiver, launcher } = saved;
  if (typeof request !== "string" || typeof launcher !== "string") return;
  const selected = readSelectedIntent(snapshot, attempt, request, launcher);
  const exact = "launch execute " + target.spec + " " + target.phase;
  const numbered = snapshot.numbered;
  if (snapshot.selection !== undefined) {
    if (!selected || target.mode !== "execute") return;
  } else if (numbered !== undefined) {
    if (!numberedTurn(numbered) || request !== numbered.choice || numberedHost(numbered) === "claude"
      || !menuDigest(snapshot.choiceBinding)) return;
  } else if (request !== exact && request !== exact + " --host codex") return;
  const data = { request, snapshot, receiver, launcher };
  const { cwd, endpoint, identity, generation } = snapshot;
  if (text !== JSON.stringify({ ...data, key: digest([data, attempt]) }) || snapshot.common !== common
    || snapshot.originKey !== originKey || !isDeepStrictEqual(snapshot.holder, holder)
    || typeof generation !== "string" || !isRecord(snapshot.own) || !isDeepStrictEqual(snapshot.own.source, LOCAL_CODEX)
    || typeof snapshot.own.id !== "string" || !terminalWord(snapshot.own.id) || snapshot.own.id === own.id
    || typeof cwd !== "string" || !checkoutPath(cwd) || cwd === target.cwd
    || typeof endpoint !== "string" || !checkoutPath(endpoint)) return;
  const expectedOwn = { source: LOCAL_CODEX, id: snapshot.own.id };
  const { root, revision } = target.installation;
  const history = continuation ? receiverHistory(attempt, generation, receiver) : undefined;
  if (continuation && !history) return;
  const approved = { request, question: proposal(snapshot, target), answer, numbered: numberedTurn(numbered) ? numbered : undefined };
  const current = () => {
    const dir = gitCommonDir(gitAt(cwd, systemRunner));
    return dir.ok && dir.value === common && (!selected || selected.current()) && readProofFile(path) === text && (!history || history.current())
      && isDeepStrictEqual(delivered(common, target.cwd, own), attempt)
      && isDeepStrictEqual(identity, [socketInstance(endpoint), writerInstance(stateDirIn(common, "writer-floor.json"))]);
  };
  const peers = async (row: WriterSelectionSession, signal: AbortSignal, unloaded: boolean) => {
    if (signal.aborted || (!history && digest(row) !== receiver) || !current()) return;
    if (unloaded && !history) return;
    const active = await observePeerTurn({ cwd, expectedOwn, revision }, root, selected?.reply ?? true, catalog,
      { ...(selected?.proof ?? approved), completedLauncher: unloaded ? "unloaded" : continuation });
    if (!active || active.binding !== launcher || signal.aborted || !current()) return;
    if (selected && selected.key !== selectionKey(expectedOwn, active.selectionId)) return;
    const siblings = selected ? await selectedPeers({ common, endpoint, key: selected.key, launcher }, signal, catalog, attempt.id) : [];
    if (!siblings || signal.aborted || !current()) return;
    if (unloaded) {
      if (!("unloaded" in active)) return;
      const local = readClaimDocuments(stateDirIn(common, "claims"), CLAUDE_CODE_SOURCE);
      if (!local.ok || local.value.some(({ claim }) => sameSession(claim.ref, expectedOwn))) return;
      const remote = await readRemoteClaimDocuments(target.cwd, {
        read: readOriginClaims(systemRunner), legacySource: () => CLAUDE_CODE_SOURCE,
      });
      if (!remote.ok || remote.value.some(r => sameHolder(r.holder, holder) && sameSession(r.document.claim.ref, expectedOwn))
        || signal.aborted || !current()) return;
      return siblings;
    }
    if (!("session" in active)) return;
    if (active.idle) idle.set(active.session, { receiver: row, pin: digest([active.session, target.cwd, revision, row]) });
    return [active.session, ...siblings];
  };
  const witnessedPair = (sender: Host, row: WriterSelectionSession) => !!history && !!numbered && current()
    && isDeepStrictEqual(snapshot, sender.snapshot) && sender.capture.peerBinding === launcher
    && sender.capture.matchesRequest(request) && sender.capture.matchesQuestion(approved.question)
    && sender.capture.matchesAnswer(answer) && digest(row) === receiver;
  return { generation, current, launcher: expectedOwn, history: history?.matches, noteOnly: history?.noteOnly, peers, witnessedPair };
}
