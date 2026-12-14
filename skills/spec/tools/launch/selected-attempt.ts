import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { observeLaunchedPeer } from "../runtime/codex/active-capture";
import type { CodexInstallationReader } from "../runtime/codex/installation";
import { readProofFile } from "../runtime/codex/launch-witness";
import { sessionKey } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import type { InteractiveTarget } from "./interactive";
import { pendingInteractiveLaunches, validTarget } from "./managed-terminal-state";
import { selectedTarget } from "./selected-choice";
import { menuSource } from "./numbered-choice";
import type { Host, Intent } from "./selected-menu";

export const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
type Reservation = { id: string; target: InteractiveTarget };
type Outcome = { status: "refused"; reason: string } | { status: "reserved"; attempt: Reservation };
const file = (common: string, key: string, number: string) => join(common, "spec-driven-start-" + key + "-" + number + ".json");

export function selectionKey(own: SessionRef, selectionId: string) {
  return hash([sessionKey(own), selectionId]);
}

export function selectedRow(host: Host, intent: Intent, number: string) {
  const { snapshot, capture } = host;
  const key = selectionKey(snapshot.own, capture.selectionId);
  const path = file(snapshot.common, key, number);
  const original = { intent, number, snapshot: hash(snapshot), launcher: capture.peerBinding };
  const before = JSON.stringify(original);
  const data = (outcome: Outcome) => JSON.stringify({ ...original, outcome });
  const existing = readProofFile(path);
  function previous(): Outcome | undefined {
    const parsed = existing && parseJson(existing);
    if (!isRecord(parsed) || !isRecord(parsed.outcome)) return;
    const { status, reason, attempt } = parsed.outcome;
    if (status === "refused" && typeof reason === "string" && data({ status, reason }) === existing) return { status, reason };
    if (status === "reserved" && isRecord(attempt) && typeof attempt.id === "string" && validTarget(attempt.target)) {
      const result = { status, attempt: { id: attempt.id, target: attempt.target } } as const;
      if (data(result) === existing) return result;
    }
  }
  let current = existing ?? before;
  function finish(outcome: Outcome) {
    const next = data(outcome);
    if (!changeIfUnchanged(path, before, next)) return false;
    current = next;
    return true;
  }
  return { key, existing, previous, begin: () => createExclusive(path, before, crypto.randomUUID()),
    current: () => readProofFile(path) === current,
    reserve: (attempt: Reservation) => finish({ status: "reserved", attempt }),
    refuse: (reason: string) => finish({ status: "refused", reason }) };
}

export async function selectedPeers(scope: { common: string; endpoint: string; key: string; launcher: string },
  signal: AbortSignal, catalog?: CodexInstallationReader, except?: string) {
  const { common, endpoint, key, launcher } = scope;
  const records = pendingInteractiveLaunches(stateDirIn(common));
  if (!records.ok) return;
  const peers = [];
  for (const row of records.value) {
    if (row.id === except || !row.observed || row.target.mode !== "execute") continue;
    const selected = ["1", "2", "3"].some(number => {
      const text = readProofFile(file(common, key, number));
      const saved = text && parseJson(text);
      return isRecord(saved) && saved.launcher === launcher && isRecord(saved.outcome)
        && isDeepStrictEqual(saved.outcome, { status: "reserved", attempt: { id: row.id, target: row.target } });
    });
    if (!selected) continue;
    const peer = await observeLaunchedPeer(row, endpoint, signal, catalog);
    if (!peer || signal.aborted) return;
    peers.push(peer);
  }
  return peers;
}

export function readSelectedIntent(snapshot: Record<string, unknown>, attempt: Reservation, request: string, launcher: string) {
  const { selection, ...host } = snapshot;
  if (!isRecord(selection) || selection.attempt !== attempt.id || !isRecord(selection.intent)
    || selection.intent.request !== request || typeof selection.number !== "string" || !/^[1-3]$/.test(selection.number)
    || typeof selection.key !== "string" || !/^[a-f0-9]{64}$/.test(selection.key) || typeof host.common !== "string") return;
  const { key, number, intent } = selection;
  const path = file(host.common, key, number);
  const text = readProofFile(path);
  const outcome = { status: "reserved", attempt: { id: attempt.id, target: attempt.target } };
  if (text !== JSON.stringify({ intent, number, snapshot: hash(host), launcher, outcome })) return;
  const { question, answer, numbered } = intent;
  const current = () => readProofFile(path) === text;
  if (question === undefined) {
    const exact = "launch execute " + attempt.target.spec + " " + attempt.target.phase;
    if (number !== "1" || (request !== exact && request !== exact + " --host codex") || answer || numbered) return;
    return { key, current, reply: false, proof: { request } };
  }
  if (typeof answer !== "string" || typeof question !== "string" || !question.startsWith("Next sessions\n")
    || !selectedTarget(answer, question, number, attempt.target)) return;
  if (numbered !== undefined) {
    if (!menuSource(numbered) || numbered.choice !== request || answer !== request || numbered.menu !== hash(question)) return;
    const source = { handoff: numbered.handoff, binding: numbered.binding, menu: numbered.menu, choice: request };
    return { key, current, reply: false, proof: { request, question, answer, numbered: source } };
  }
  return { key, current, reply: true, proof: { request, question, answer } };
}
