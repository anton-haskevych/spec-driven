import { resumeChoice } from "../resume-choice";
import type { PhasePickup } from "./phase-pickup";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { readEntry, validOperation } from "./managed-entry-intent";
import type { bindNativeStep } from "./native-pickup";
import { entryOperation } from "./shared-handoff";

type Bound = Extract<Awaited<ReturnType<typeof bindNativeStep>>, { ok: true }>["value"];

export function pickupSource(saved: Record<string, unknown>) {
  const pin = saved.mode === "resume" && saved.execute === undefined ? saved.resume
    : saved.mode === "execute" && saved.resume === undefined && saved.orientationTurn === undefined ? saved.execute : undefined;
  if (!isRecord(pin) || typeof pin.originKey !== "string" || !pin.originKey) return;
  const { recordHead } = pin;
  const plan = pin.plan === "files" ? { kind: "files" } as const
    : pin.plan === "joined" && typeof recordHead === "string" && fullCommit(recordHead)
      ? { kind: "joined", recordHead } as const : undefined;
  if (plan) return { plan, originKey: pin.originKey };
}

type EntryBinding = Pick<Bound, "base" | "origin" | "file"> & { launchCommit?: string; native: Pick<Bound["native"], "own" | "holder"> };

export function nativeEntry(bound: EntryBinding) {
  if (readEntry(bound.file + ".handoff") === undefined) return originalEntry(bound);
}

export function originalEntry({ base, native, origin, file, launchCommit }: EntryBinding) {
  const saved = parseJson(readEntry(file) ?? "");
  if (!isRecord(saved) || !isRecord(saved.target) || typeof saved.target.head !== "string" || !fullCommit(saved.target.head)) return;
  if (launchCommit !== undefined && saved.target.head !== launchCommit) return;
  const source = pickupSource(saved);
  if (!source || source.originKey !== origin) return;
  const { plan } = source;
  const target = { ...base.target, head: saved.target.head, ...(saved.target.fresh === true && { fresh: true as const }) };
  const op = entryOperation({ ...base, target, runtime: "codex", plan }, saved, native);
  if (op && validOperation(op) && op.action === (saved.mode === "resume" ? "confirm" : "execute")) return { target, plan, op };
}

export async function workingTurn(op: NonNullable<ReturnType<typeof nativeEntry>>["op"],
  captured: Pick<PhasePickup, "originalTurn" | "matchesAnswer" | "readReply"> & { selectionId: string }, mode: "resume" | "execute") {
  if (mode === "execute") return op.action === "execute" && captured.originalTurn === captured.selectionId;
  const text = await captured.readReply?.();
  return op.action === "confirm" && op.orientationTurn === captured.originalTurn && captured.selectionId !== captured.originalTurn
    && !!text && captured.matchesAnswer(text) && resumeChoice(text, op.target.phase, op.target.fresh ? "start" : "resume") === op.target.phase;
}
