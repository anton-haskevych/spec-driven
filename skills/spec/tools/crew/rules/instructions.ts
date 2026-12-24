import { samePhase } from "../../core/phase-title";

// What a person told a crew, and to whom it applies. Everything that shows or passes on an instruction asks here.

export interface Instruction {
  // "i12", counted over all crews of this computer.
  id: string;
  // A promise is what the overseer told the person it will do. Workers never read one.
  kind: "instruction" | "promise";
  // What it is about. Without a spec the whole crew, without a phase the whole spec.
  spec?: string;
  phase?: string;
  forWorkers?: true;
  // As the person said it.
  words: string;
  // How the overseer read that.
  meaning: string;
  why?: string;
  replaces: readonly string[];
  // The messages it comes from.
  saidIn: readonly string[];
  endedAt?: number;
  bySession: string;
  madeAt: number;
}

type Scope = Pick<Instruction, "spec" | "phase">;

// A worker has one phase, a babysitter those of its PR group.
export type Reader = "overseer" | { spec: string; phases: readonly string[] };

export interface Current {
  row: Instruction;
  // Narrower ones that count instead of it in their own place.
  except: Instruction[];
}

export function currentInstructions(rows: readonly Instruction[], reader: Reader): Current[] {
  return rows.flatMap((row) => {
    if (row.endedAt !== undefined || !isReadBy(row, reader)) return [];
    const places = reader === "overseer" ? [row] : reader.phases.map((phase) => ({ spec: reader.spec, phase })).filter((place) => covers(row, place));
    const counts = places.filter((place) => !isReplacedAt(rows, row, place));
    if (!counts.length) return [];
    const except = rows.filter((other) => other.replaces.includes(row.id) && speaksAt(rows, other, other)
      && (reader === "overseer" || places.some((place) => covers(other, place))));
    return [{ row, except }];
  });
}

export interface InstructionChange {
  // What it doesn't know yet, and what it still goes by although it counts no longer.
  added: string[];
  ended: string[];
}

// What one worker has to be told: what counts for it now against what it knows. One that knows undefined was given none.
export function instructionChanges(rows: readonly Instruction[], reader: Reader, known: readonly string[] = []): InstructionChange | undefined {
  const now = currentInstructions(rows, reader).map(({ row }) => row.id);
  const added = now.filter((id) => !known.includes(id)), ended = known.filter((id) => !now.includes(id));
  return added.length || ended.length ? { added, ended } : undefined;
}

function isReadBy({ kind, forWorkers }: Instruction, reader: Reader): boolean {
  return reader === "overseer" || (kind === "instruction" && forWorkers === true);
}

// One that is at least as wide replaces for good. A narrower one is an exception, and counts only as long as it holds.
function isReplacedAt(rows: readonly Instruction[], row: Instruction, place: Scope): boolean {
  return rows.some((other) => other.replaces.includes(row.id) && covers(other, place) && (covers(other, row) || speaksAt(rows, other, place)));
}

// It holds there itself, or whatever replaced it there does.
function speaksAt(rows: readonly Instruction[], row: Instruction, place: Scope): boolean {
  const followers = rows.filter((other) => other.replaces.includes(row.id) && covers(other, place));
  return followers.length ? followers.some((other) => speaksAt(rows, other, place)) : row.endedAt === undefined;
}

// Whether what is said about one place holds for all of another.
function covers(wide: Scope, narrow: Scope): boolean {
  if (wide.spec === undefined) return true;
  if (wide.spec !== narrow.spec) return false;
  return wide.phase === undefined || (narrow.phase !== undefined && isPhaseOrPartOf(narrow.phase, wide.phase));
}

// Phase 3a was split from phase 3, or added after it.
function isPhaseOrPartOf(phase: string, whole: string): boolean {
  return samePhase(phase, whole) || (/^[\d.]+$/.test(whole) && phase.startsWith(whole) && /^[a-z]+$/i.test(phase.slice(whole.length)));
}

export const aboutText = ({ spec, phase }: Scope): string => spec === undefined ? "the whole crew" : phase === undefined ? spec : `${spec} ${phase}`;
