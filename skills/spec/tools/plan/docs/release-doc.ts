import { isRecord } from "../../core/frontmatter";
import { requiredText, stringArray, wholeNumber, withoutUndefined } from "../../core/read-fields";
import { readDeliveredPhases, type DeliveredPhase } from "./delivery-doc";

// Somebody asked to ship what is finished. While it is on the spec document nothing new starts on the spec.
export interface ReleaseRequest {
  id: string;
  askedBy: string;
  askedAt: string;
  // Phases that may still be worked on before the seal.
  finish: string[];
  sealed?: SealedRelease;
  // Sealed without a number: look the PR up before creating one.
  pr?: number;
}

// What the PR carries. From here on only its own worker moves the branch.
export interface SealedRelease {
  branch: string;
  base: string;
  head: string;
  planVersion: number;
  // Groups that ship alone. The spec forgets them when the merge is recorded, and they stay free.
  shipAlone: string[];
  phases: DeliveredPhase[];
}

export function readReleaseRequest(value: unknown, problems: string[]): ReleaseRequest | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    problems.push("release must be an object with id, askedBy, askedAt and finish");
    return undefined;
  }
  return withoutUndefined({
    id: requiredText(value.id, "release.id", problems) ?? "",
    askedBy: requiredText(value.askedBy, "release.askedBy", problems) ?? "",
    askedAt: requiredText(value.askedAt, "release.askedAt", problems) ?? "",
    finish: stringArray(value.finish, "release.finish", problems, "4"),
    sealed: readSealed(value.sealed, problems),
    pr: value.pr === undefined ? undefined : wholeNumber(value.pr, "release.pr", problems, 1),
  });
}

function readSealed(value: unknown, problems: string[]): SealedRelease | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !Array.isArray(value.phases)) {
    problems.push("release.sealed must be an object with branch, base, head, planVersion and phases");
    return undefined;
  }
  return {
    branch: requiredText(value.branch, "release.sealed.branch", problems) ?? "",
    base: requiredText(value.base, "release.sealed.base", problems) ?? "",
    head: requiredText(value.head, "release.sealed.head", problems) ?? "",
    planVersion: wholeNumber(value.planVersion, "release.sealed.planVersion", problems, 1) ?? 1,
    shipAlone: stringArray(value.shipAlone, "release.sealed.shipAlone", problems, "F"),
    phases: readDeliveredPhases(value.phases, "release", problems),
  };
}
