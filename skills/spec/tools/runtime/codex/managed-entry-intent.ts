import { lstatSync } from "node:fs";
import { readIfPresent } from "../../claims/atomic-file";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { stateDir, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import { sessionKey } from "../identity";
import type { SessionRef } from "../sessions";

export type EntryOperation = { shared: true; generation: string; target: PickupTarget; orientationTurn?: string } & (
  | { action: "resume" | "execute"; confirmed?: never; confirmation?: never }
  | { action: "confirm"; confirmed: true; confirmation: PickupConfirmation }
);

export function validOperation(op: EntryOperation): boolean {
  if (op.shared !== true || !op.generation || !op.target) return false;
  const turn = op.orientationTurn;
  if (turn !== undefined && (op.action === "execute" || typeof turn !== "string" || !turn || turn !== turn.trim())) return false;
  if (op.action === "confirm") return op.confirmed === true && !!op.confirmation;
  return (op.action === "resume" || op.action === "execute") && op.confirmed === undefined && op.confirmation === undefined;
}

export interface Intent {
  file: string;
  text: string;
}

export function entryFile(git: Git, own: SessionRef, target: Pick<PickupTarget, "spec" | "phase">): Result<string> {
  const key = JSON.stringify([sessionKey(own), target.spec, target.phase]);
  return stateDir(git, "entry-" + Bun.CryptoHasher.hash("sha256", key, "hex") + ".json");
}

export function successFile(file: string): string {
  return file + ".success";
}

export function readEntry(file: string): string | undefined {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw Error("unsafe entry receipt");
  return readIfPresent(file);
}

export function pendingIntent(intent: Intent): boolean {
  return readEntry(intent.file) === intent.text;
}

