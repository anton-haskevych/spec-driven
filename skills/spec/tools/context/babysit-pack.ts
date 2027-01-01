import type { PhaseState, SpecState } from "../core/spec-state";
import type { WorkflowEntry } from "./overview";
import { splitHold } from "./request";
import { phasesToShip } from "../plan/delivery-history";
import { carriedPhases } from "../plan/release-phases";
import type { SpecPrs } from "../plan/spec-prs";
import { prBranch } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { JoinedPlan } from "../plan/state-source";
import { branchOf, type SpecLayout } from "../pr/groups";

export interface BabysitPackInput extends WorkflowEntry {
  state: SpecState;
  doctor: string;
  settings?: string;
  layout?: SpecLayout;
  // What earlier PRs of this spec carried.
  plan?: JoinedPlan;
  prs?: SpecPrs;
  // This session was sent with hold, whatever its request says now.
  sentWithHold?: boolean;
}

interface PackGroup {
  name: string;
  branch: string;
  phases: PhaseState[];
  final: boolean;
}

const FINAL_PR_LINE = "The final PR: every phase outside the ship-alone groups ships here, from feat/<spec>. Follow babysit.md → *The final PR*.";

const releaseLine = (head: string) => `A requested release: this PR ships only the phases below, checked at ${head.slice(0, 7)}. Other phases of the spec stay open and are not part of it. Follow babysit.md → *A requested release*.`;

export function babysitPack({ state, doctor, settings, layout, plan, prs, sentWithHold = false, onWorkflow }: BabysitPackInput, hint: string | undefined): string {
  const typed = splitHold(hint?.split(/\s+/).filter(Boolean) ?? []), hold = typed.hold || sentWithHold;
  const requested = typed.group.join(" ") || undefined;
  const spec = state.spec.name;
  const groups = [...new Set(state.phases.flatMap((phase) => (phase.edges.pr === undefined ? [] : [phase.edges.pr])))];
  const whole = packGroup(state, groups, requested, layout);
  const release = whole?.final ? plan?.spec.release?.sealed : undefined;
  const left = whole && phasesToShip(whole.final ? carriedPhases(whole.phases, plan?.spec) : whole.phases, plan, prs);
  const group = whole && left?.length ? { ...whole, phases: left } : whole;
  const list = groups.length > 0 ? groups.join(", ") : "none";
  if (group === undefined) return requested === undefined ? `No PR group named; its groups: ${list}. Ask which PR to babysit.` : `No PR group ${requested} in ${spec}; its groups: ${list}. Tell the user and stop.`;

  const open = group.phases.filter((phase) => !phase.done).map((phase) => phase.id);
  if (!open.length) onWorkflow?.("babysit");
  return [
    `Covers babysit.md's reads: the PR group's phases and the project settings.${onWorkflow ? "" : " Read [babysit.md](babysit.md) now and follow it."}`,
    ...(hold ? ["Mode: hold-for-review (`hold`)."] : []),
    ...(settings ? [settings] : []),
    ...(release ? [releaseLine(release.head)] : group.final ? [FINAL_PR_LINE] : []),
    `### PR group ${group.name} · branch ${group.branch}\n${group.phases.map((phase) => `- [${phase.done ? "x" : " "}] ${phase.id} — ${phase.name}`).join("\n")}`,
    ...(open.length > 0 ? [`Open phases in group ${group.name}: ${open.join(", ")}. The PR isn't ready: tell the user and stop.`] : []),
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

function packGroup(state: SpecState, groups: readonly string[], requested: string | undefined, layout: SpecLayout | undefined): PackGroup | undefined {
  const spec = state.spec.name;
  if (layout?.finalPr && (requested === undefined || requested.toLowerCase() === DEFAULT_PR_GROUP)) {
    return { name: DEFAULT_PR_GROUP, branch: branchOf(layout, DEFAULT_PR_GROUP), phases: layout.finalPr.phases, final: true };
  }
  const known = groups.find((candidate) => candidate === requested);
  if (known === undefined) return undefined;
  const branch = layout ? branchOf(layout, known) : prBranch(spec, known);
  return { name: known, branch, phases: state.phases.filter((phase) => phase.edges.pr === known), final: false };
}
