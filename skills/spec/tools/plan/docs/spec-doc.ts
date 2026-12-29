import { isRecord, type FrontmatterData } from "../../core/frontmatter";
import { optionalText, requiredText, stringArray, wholeNumber, withoutUndefined } from "../../core/read-fields";
import { readFocusFields, readLifecycleFields, readShipField, type FocusBand, type ShipMode } from "../../core/spec-meta";
import { readObject, type DocRead } from "./read";
import { preferredGroups } from "../docs/preferred-groups";
import { readAttributions, readBranchPushes, type Attribution, type BranchPush } from "./branch-push";
import { readReleaseRequest, type ReleaseRequest } from "./release-doc";

// Crew state of a spec in spec-branch mode (oversee-one-spec): where feat/<spec> was cut from, and the
// groups that ship alone from the default branch. Record only; never in CLAUDE.md.
export interface SpecBranch {
  cutFrom: string;
  isolated?: true;
  // Absent on a spec branch cut before 2.70.0.
  cutAt?: string;
  shipAlone: string[];
  // Every known move of the branch since it was cut. It ends with the branch.
  pushes?: BranchPush[];
  attributed?: Attribution[];
}

// A spec on the record. Fields from `focus` on are read with the same readers as CLAUDE.md, so a value
// reads the same from a file and from the record.
export interface SpecDoc {
  preferredOrder?: string[][];
  lastRevision?: string;
  name: string;
  // +1 on every change to the phase list, edges, PR groups or tasks; a tick never raises it.
  planVersion: number;
  phases: string[];
  joinedAt: string;
  joinedFrom: string;
  layout: number;
  // From layout 2: the spec's stage, as CLAUDE.md's `status:` held it before.
  status?: string;
  // Only automatic closure leaves named follow-ups executable.
  followUps?: string[];
  focus?: FocusBand;
  owner?: string;
  ship?: ShipMode;
  stale?: string;
  dropped?: string;
  specBranch?: SpecBranch;
  // Its presence is the hold. It outlives the shared branch, and the write that publishes the next one removes it.
  release?: ReleaseRequest;
}

export function readSpecDoc(value: unknown): DocRead<SpecDoc> {
  return readObject(value, "spec", readSpecFields);
}

function readSpecFields(fields: FrontmatterData, problems: string[]): SpecDoc {
  if (fields.phases === undefined) problems.push("phases must be a list of phase ids");
  const focus = readFocusFields(fields);
  const ship = readShipField(fields);
  const { problems: lifecycleProblems, ...notes } = readLifecycleFields(fields);
  problems.push(...focus.problems, ...ship.problems, ...lifecycleProblems);
  const phases = stringArray(fields.phases, "phases", problems);
  return withoutUndefined({
    name: requiredText(fields.name, "name", problems) ?? "",
    planVersion: wholeNumber(fields.planVersion, "planVersion", problems, 1) ?? 1,
    phases,
    preferredOrder: preferredGroups(fields.preferredOrder, phases, problems),
    lastRevision: optionalText(fields.lastRevision, "lastRevision", problems),
    joinedAt: requiredText(fields.joinedAt, "joinedAt", problems) ?? "",
    joinedFrom: requiredText(fields.joinedFrom, "joinedFrom", problems) ?? "",
    layout: wholeNumber(fields.layout, "layout", problems) ?? 0,
    status: optionalText(fields.status, "status", problems),
    followUps: fields.followUps === undefined ? undefined : stringArray(fields.followUps, "followUps", problems),
    focus: focus.focus,
    owner: focus.owner,
    ship: ship.ship,
    ...notes,
    specBranch: readSpecBranch(fields.specBranch, problems),
    release: readReleaseRequest(fields.release, problems),
  });
}

function readSpecBranch(value: unknown, problems: string[]): SpecBranch | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    problems.push("specBranch must be an object with cutFrom and shipAlone");
    return undefined;
  }
  const cutFrom = requiredText(value.cutFrom, "specBranch.cutFrom", problems);
  const cutAt = optionalText(value.cutAt, "specBranch.cutAt", problems);
  const shipAlone = stringArray(value.shipAlone, "specBranch.shipAlone", problems);
  const pushes = readBranchPushes(value.pushes, problems);
  const attributed = readAttributions(value.attributed, problems);
  if (value.isolated !== undefined && (value.isolated !== true || !cutFrom || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(cutFrom)))
    problems.push("Invalid isolated spec branch");
  return cutFrom === undefined ? undefined : withoutUndefined({ cutFrom, cutAt, shipAlone, pushes, attributed, ...(value.isolated === true && { isolated: true as const }) });
}
