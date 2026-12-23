import { statSync } from "node:fs";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import type { EntryReceipt } from "../codex/entry-success";
import type { CodexInstallation } from "../codex/installation";
import type { FileHistory } from "../codex/shared-handoff-scope";
import type { ClaudeEntryReceipt } from "./active-capture";

interface ConfirmedPickup {
  kind: "confirmed-resume";
  completed: string;
  turn: string;
  scope: {
    action: "confirm";
    request: string;
    generation: string;
    receipt: ClaudeEntryReceipt;
    codex: CodexInstallation;
    confirmation: PickupConfirmation;
    packDigest: string;
  };
  approved: boolean;
  unanswered: boolean;
}

export interface StageB {
  receipt: EntryReceipt;
  pickup: ConfirmedPickup;
  orientation: string;
}

interface HandoffProposal {
  caller: ClaudeEntryReceipt;
  selectionId: string;
  request: string;
  generation: string;
  receipt: EntryReceipt;
  confirmation: PickupConfirmation;
  orientation: string;
  head: string;
  path: string;
  note: string;
  action: "handoff";
  noteTurn: string;
  destination: { originKey: string; branch: string; docs: string; release: true; endRegistration: boolean };
  history: FileHistory;
}

export function orientationBinding({ completed, scope }: ConfirmedPickup, intent: string) {
  const { action, receipt: { selectionId, ...caller }, ...rest } = scope;
  const checkout = [caller.cwd, caller.common, caller.gitDir].map(path => {
    const { dev, ino } = statSync(path, { bigint: true });
    return String(dev) + ":" + ino;
  });
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([completed, caller, checkout, rest, intent]), "hex");
}

export function attempt(proposal: HandoffProposal, turn: string) {
  const { selectionId, caller: { selectionId: current, ...caller }, ...stable } = proposal;
  return { turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify([caller, stable, turn]), "hex") };
}

export function notePin(scope: HandoffProposal, pickup: ConfirmedPickup, work: string, turn: string) {
  // Active selection IDs change on every invocation, even within one confirmed process.
  const { selectionId, ...caller } = scope.caller;
  const selection = [caller, pickup.scope.codex];
  const binding = [scope.receipt.binding, scope.receipt.nonce, scope.orientation, selection,
    pickup.completed, pickup.turn, pickup.scope.receipt.selectionId, pickup.scope.request, pickup.scope.packDigest,
    work, turn, scope.path, scope.note];
  return JSON.stringify({ turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify(binding), "hex") });
}
