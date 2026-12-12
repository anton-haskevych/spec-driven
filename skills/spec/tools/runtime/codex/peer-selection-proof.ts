import { realpathSync } from "node:fs";
import { writerInstance } from "./writer-instance";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { matchingMirror } from "../../claims/managed-owner";
import { claimOriginKey } from "../../claims/managed-store";
import { readClaimDocuments } from "../../claims/read-documents";
import type { RemoteClaimDocument } from "../../claims/remote-documents";
import { sameHolder, type Holder } from "../../claims/remote-payload";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { terminalWord } from "../../launch/request";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSession, sessionKey } from "../identity";
import { editRegistration } from "../managed-edit-checks";
import type { RuntimeSession, SessionRef } from "../sessions";
import { GENERATION, type WriterInstallation } from "../writer-contract";
import { originalProof } from "./entry-recovery";
import type { EntryReceipt } from "./entry-success";
import { entryFile, readEntry, successFile, validOperation } from "./managed-entry-intent";
import { pickupSource } from "./native-execute-entry";
import { entryOperation } from "./shared-handoff";

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export type PeerInstance = { kind: "claude-entry"; pid: number; procStart: string }
  | { kind: "codex-entry"; binding: string };

interface Attestation {
  cwd: string;
  ref: SessionRef;
  target: PickupTarget;
  installations: readonly WriterInstallation[];
  generation: string;
  receipt: EntryReceipt;
  instance: PeerInstance;
}

function location(common: string, ref: SessionRef, { spec, phase }: Pick<PickupTarget, "spec" | "phase">) {
  return join(common, "spec-driven-peer-" + digest([sessionKey(ref), spec, phase]) + ".json");
}

function stamp(input: Attestation, selectionId: string) {
  const { cwd, ref, target, generation, installations, receipt, instance } = input;
  const git = gitAt(cwd, systemRunner);
  const file = entryFile(git, ref, target);
  const common = gitCommonDir(git);
  const origin = claimOriginKey(git);
  if (!file.ok || !common.ok || !origin.ok || !origin.value || !GENERATION.test(generation)
    || !terminalWord(selectionId) || receipt.registration.kind !== "registered") return;
  const floor = stateDirIn(common.value, "writer-floor.json");
  const expected = JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value });
  if (readEntry(floor) !== expected || readEntry(file.value + ".handoff") !== undefined) return;
  const entry = readEntry(file.value);
  const success = readEntry(successFile(file.value));
  const active = readEntry(file.value + (instance.kind === "claude-entry" ? ".claude" : ".installed"));
  if (!entry || !success || !active) return;
  const hash = digest([cwd, common.value, sessionKey(ref), selectionId, instance, expected, writerInstance(floor),
    entry, success, active, receipt.binding, receipt.nonce, receipt.registration.sha]);
  return { file: location(common.value, ref, target), text: JSON.stringify({ selectionId, hash }) };
}

export function savePeerSelection(input: Attestation, selectionId: string) {
  try {
    const pin = stamp(input, selectionId);
    if (pin) createExclusive(pin.file, pin.text, crypto.randomUUID());
  } catch {
    // A successful pickup remains owned even when another checkout cannot verify it.
  }
}

export function peerEntry(caller: string, peer: RuntimeSession, holder: Holder, remote: RemoteClaimDocument,
  installations: readonly WriterInstallation[], instance: PeerInstance) {
  const { ref, cwd } = peer;
  const { spec, phase, branch } = remote.document.claim;
  if (cwd === caller || realpathSync(cwd) !== cwd || peer.status !== "busy" || peer.attention || peer.parent || peer.continuation
    || !sameSession(remote.document.claim.ref, ref) || remote.document.claim.workspace !== cwd || !sameHolder(holder, remote.holder)) return;
  const git = gitAt(cwd, systemRunner);
  const main = gitAt(caller, systemRunner);
  const top = git.out(["rev-parse", "--show-toplevel"]);
  const common = gitCommonDir(git);
  const current = git.out(["branch", "--show-current"]);
  const origin = claimOriginKey(git);
  const file = entryFile(git, ref, { spec, phase });
  if (!file.ok || !top.ok || top.value !== cwd || !current.ok || !current.value || current.value !== branch
    || !common.ok || !origin.ok || !origin.value || !isDeepStrictEqual(origin, claimOriginKey(main))) return;
  const pin = readEntry(location(common.value, ref, { spec, phase }));
  const saved = parseJson(pin ?? "");
  const intent = parseJson(readEntry(file.value) ?? "");
  if (!isRecord(saved) || typeof saved.selectionId !== "string" || !isRecord(intent) || !isRecord(intent.target)
    || typeof intent.generation !== "string" || intent.target.spec !== spec || intent.target.phase !== phase
    || intent.target.branch !== branch || intent.target.docs !== "main" || typeof intent.target.head !== "string"
    || typeof intent.target.defaultBranch !== "string") return;
  const target = { spec, phase, branch: current.value, docs: "main", head: intent.target.head, defaultBranch: intent.target.defaultBranch } as const;
  const source = pickupSource(intent);
  if (!source || source.originKey !== origin.value || source.plan.kind !== "joined") return;
  const actor = { own: ref, holder, runner: systemRunner };
  const operation = entryOperation({ cwd, target, shared: true, runtime: ref.source.runtime, plan: source.plan,
    generation: intent.generation }, intent, actor);
  if (!operation || !validOperation(operation)) return;
  const proof = originalProof(cwd, operation, actor);
  if (!proof?.current() || proof.receipt.registration.kind !== "registered") return;
  const { selectionId } = saved;
  const { generation } = intent;
  const check = () => stamp({ cwd, ref, target, installations, instance, receipt: proof.receipt, generation }, selectionId);
  if (check()?.text !== pin) return;
  const docs = readClaimDocuments(stateDirIn(common.value, "claims"), CLAUDE_CODE_SOURCE);
  if (!docs.ok) return;
  const mine = docs.value.filter(d => sameSession(d.claim.ref, ref) || d.claim.workspace === cwd);
  const [local] = mine;
  if (mine.length !== 1 || !local || !matchingMirror(local, remote, holder)
    || !proof.proof.matchesClaim({ local, remote, originKey: origin.value })) return;
  const port = gitRecordPort(main);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return;
  const view = openRecordView(port, tip);
  if (!view.ok || !editRegistration(main, cwd, target, ref, holder, proof.receipt.registration, view.value)) return;
  const latest = check();
  if (latest && latest.text === pin && readEntry(latest.file) === pin && proof.current()) return saved.selectionId;
}
