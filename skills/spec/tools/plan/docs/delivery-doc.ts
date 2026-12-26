import { isRecord } from "../../core/frontmatter";
import { optionalText, requiredText, stringArray, wholeNumber, withoutUndefined } from "../../core/read-fields";

// What a PR carried when it was submitted. It belongs to that PR number only: a document reused for another PR
// can still hold it when an older plugin wrote the new number.
export interface Delivery {
  number: number;
  base?: string;
  head: string;
  phases: DeliveredPhase[];
}

export interface DeliveredPhase {
  id: string;
  tasks: string[];
  // Commits the tasks recorded. A later head must still contain them.
  commits: string[];
}

// One verified merge of a phase's work, kept on the phase: a restarted integration replaces the PR document.
export interface PhaseMerge {
  number: number;
  head: string;
  mergedSha: string;
  passedGate?: string;
  tasks: string[];
}

export function readDelivery(value: unknown, problems: string[]): Delivery | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !Array.isArray(value.phases)) {
    problems.push("delivery must be an object with number, head and phases");
    return undefined;
  }
  return withoutUndefined({
    number: wholeNumber(value.number, "delivery.number", problems, 1) ?? 0,
    base: optionalText(value.base, "delivery.base", problems),
    head: requiredText(value.head, "delivery.head", problems) ?? "",
    phases: readDeliveredPhases(value.phases, "delivery", problems),
  });
}

export function readDeliveredPhases(values: readonly unknown[], where: string, problems: string[]): DeliveredPhase[] {
  return values.map((phase) => {
    const fields = isRecord(phase) ? phase : {};
    return {
      id: requiredText(fields.id, `${where} phase id`, problems) ?? "",
      tasks: stringArray(fields.tasks, `${where} phase tasks`, problems, "1.1"),
      commits: stringArray(fields.commits, `${where} phase commits`, problems, "b04412a8"),
    };
  });
}

export function readMerges(value: unknown, problems: string[]): PhaseMerge[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    problems.push("merges must be a list");
    return undefined;
  }
  return value.map((merge: unknown) => {
    const fields = isRecord(merge) ? merge : {};
    return {
      number: wholeNumber(fields.number, "merge number", problems, 1) ?? 0,
      head: requiredText(fields.head, "merge head", problems) ?? "",
      ...(fields.passedGate !== undefined && { passedGate: requiredText(fields.passedGate, "merge gate", problems) ?? "" }),
      mergedSha: requiredText(fields.mergedSha, "merge mergedSha", problems) ?? "",
      tasks: stringArray(fields.tasks, "merge tasks", problems, "1.1"),
    };
  });
}
