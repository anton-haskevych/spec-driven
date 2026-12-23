import { isDeepStrictEqual } from "node:util";
import type { HandoffRequest } from "../../commands/managed-handoff";
import { isRecord } from "../../core/frontmatter";
import type { EditDeps } from "../managed-edit";
import { type EntryOperation } from "./managed-entry-intent";
import type { SharedCycleRequest } from "./shared-cycle";

type Held = Omit<Extract<SharedCycleRequest, { action: "file-note" }>, "args" | "action">;
export type SharedHandoffRequest = Held & Pick<HandoffRequest, "head" | "plan"> & { action: "handoff" };


type EntryInput = Pick<SharedHandoffRequest, "cwd" | "generation" | "shared" | "target" | "runtime" | "plan">;
export function entryOperation(input: EntryInput | SharedHandoffRequest, saved: unknown, deps: Pick<EditDeps, "own" | "holder">): EntryOperation | undefined {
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

