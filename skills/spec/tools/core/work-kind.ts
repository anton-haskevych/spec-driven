export const WORK_KINDS = ["design", "code", "setup", "check", "ask"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export function isWorkKind(value: unknown): value is WorkKind {
  return typeof value === "string" && (WORK_KINDS as readonly string[]).includes(value);
}

export const isCode = (kind: WorkKind): boolean => kind === "code";

// Work that ships nothing has a branch and folder of its own. Design and asks stay where the next code phase finds them.
const WORKS_APART: Record<WorkKind, boolean> = { design: false, code: false, setup: true, check: true, ask: false };

export const worksApart = ({ work }: { work?: WorkKind }): boolean => work !== undefined && WORKS_APART[work];

// None: a phase from before the kinds that builds nothing. Nobody knows who can do it.
export function phaseWork(phase: { work?: WorkKind; code?: boolean }): WorkKind | undefined {
  return phase.work ?? (phase.code === false ? undefined : "code");
}

export function readWork(work: unknown, code: boolean): { work?: WorkKind; code: boolean } {
  return isWorkKind(work) ? { work, code: isCode(work) } : { code };
}

export function needsReason(target: WorkKind | undefined): boolean {
  return target === "setup" || target === "check" || target === "ask";
}

export function builds(phase: { work?: WorkKind; code: boolean }): boolean {
  return phase.code || phase.work === "design";
}

export function newWorkProblem(id: string, { work, code }: { work?: unknown; code?: unknown }): string | undefined {
  if (!isWorkKind(work)) return `phase ${id}: say what kind of work it is: design, code, setup, check or ask`;
  if (code !== undefined && code !== isCode(work)) return `phase ${id}: work ${work} requires code: ${isCode(work)}`;
  return undefined;
}

export function implicitPredecessors<T extends { code: boolean; work?: WorkKind }>(phases: readonly T[], index: number): T[] {
  const phase = phases[index];
  const earlier = phases.slice(0, index);
  return phase && builds(phase) ? earlier.filter(p => !needsReason(p.work)) : earlier;
}

// A builder can bypass an independent stream of setup, checks and asks.
export function linearPredecessors<T extends { code: boolean; work?: WorkKind }>(phases: readonly T[], index: number, open: (phase: T) => boolean): T[] {
  const earlier = implicitPredecessors(phases, index).filter(open);
  const last = earlier.at(-1);
  if (!last) return [];
  const skipped = builds(last) && earlier.findLast(p => needsReason(p.work));
  return skipped ? [skipped, last] : [last];
}
