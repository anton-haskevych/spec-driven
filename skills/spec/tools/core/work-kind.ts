export const WORK_KINDS = ["design", "code", "setup", "check", "ask"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

export function isWorkKind(value: unknown): value is WorkKind {
  return typeof value === "string" && (WORK_KINDS as readonly string[]).includes(value);
}

export const isCode = (kind: WorkKind): boolean => kind === "code";

export function readWork(work: unknown, code: boolean): { work?: WorkKind; code: boolean } {
  return isWorkKind(work) ? { work, code: isCode(work) } : { code };
}

export function needsReason(target: WorkKind | undefined): boolean {
  return target === "setup" || target === "check" || target === "ask";
}

export function builds(phase: { work?: WorkKind; code: boolean }): boolean {
  return phase.code || phase.work === "design";
}
