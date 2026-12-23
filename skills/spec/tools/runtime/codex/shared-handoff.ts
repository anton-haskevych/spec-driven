import { isDeepStrictEqual } from "node:util";
import type { ClaimCaller } from "../../claims/managed-owner";
import type { HandoffRequest } from "../../claims/release-recovery";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { isRecord } from "../../core/frontmatter";
import type { RuntimeId } from "../sessions";
import { type EntryOperation } from "./managed-entry-intent";

interface EntryInput {
  cwd: string;
  generation: string;
  shared: true;
  target: PickupTarget;
  runtime: RuntimeId;
  plan: HandoffRequest["plan"];
}

export function entryOperation(input: EntryInput, saved: unknown, deps: Pick<ClaimCaller, "own" | "holder">): EntryOperation | undefined {
  const { cwd, generation, shared, target } = input;
  const { own, holder } = deps;
  if (!isRecord(saved) || saved.schema !== 1 || saved.stage !== "claim" || saved.cwd !== cwd
    || saved.generation !== generation || !isDeepStrictEqual(saved.own, own)
    || !isDeepStrictEqual(saved.holder, holder) || !isDeepStrictEqual(saved.target, target)) return;
  const { resume, orientationTurn } = saved;
  if (saved.mode === "execute" && resume === undefined && orientationTurn === undefined)
    return { action: "execute", shared, generation, target };
  if (saved.mode !== "resume" || !isRecord(resume) || resume.plan !== input.plan.kind) return;
  const { main, recordHead, originKey } = resume;
  const plan = input.plan.kind;
  if (typeof main !== "string" || typeof originKey !== "string" || (recordHead !== null && typeof recordHead !== "string")
    || (input.runtime === "codex" ? typeof orientationTurn !== "string" : orientationTurn !== undefined)) return;
  const confirmation = { ...target, main, recordHead, plan, originKey, cwd, own, holder };
  return { action: "confirm", confirmed: true, confirmation, shared, generation, target,
    ...(typeof orientationTurn === "string" && { orientationTurn }) };
}
