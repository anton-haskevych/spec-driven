import { allowsEdit } from "./edit-scope";
import type { Pick } from "./pick";
import { rowKey } from "../core/row-key";
import { otherSpec } from "./spec-scope";
import { parseJson } from "../core/json";
import { launchRequest } from "../launch/request";
import type { LeaseOverlap } from "../workspaces/coordination";

const PREPARE = "prepare:";

function otherPreparation(other: string, repository: string, work: Pick): boolean {
  const tuple = parseJson(other);
  if (!Array.isArray(tuple) || tuple.length !== 4 || JSON.stringify(tuple) !== other) return false;
  const [common, spec, phase, tree] = tuple;
  if (common !== repository || tree !== null || typeof spec !== "string" || typeof phase !== "string") return false;
  const request = launchRequest(["execute", spec, phase]);
  return request.ok && request.value.target === phase && rowKey({ spec, phase }) !== rowKey(work);
}

// While the folder of one phase is made, others may be made beside it.
export function preparationScope(repository: string, work: Pick): LeaseOverlap {
  return { scope: PREPARE + launchScope(repository, work).scope, permits: (other) => otherPreparation(other, repository, work) };
}

// What a start may overlap with: writes for other specs, other folders in the making and edits that leave this phase alone.
export function launchScope(repository: string, work: Pick): LeaseOverlap {
  const { spec, phase } = work;
  return {
    scope: JSON.stringify([repository, spec, phase, null]),
    permits(other) {
      if (otherSpec(other, repository, spec)) return true;
      if (other.startsWith(PREPARE)) return otherPreparation(other.slice(PREPARE.length), repository, work);
      return other.startsWith("edit:") && allowsEdit(other, repository, { spec, id: phase });
    },
  };
}
