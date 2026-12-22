import type { ShipMode } from "../core/spec-meta";

export interface BriefRequest {
  overseer: string;
  spec: string;
  target: { phase: string } | { group: string };
  tree: string;
  ship?: { mode: ShipMode; from: "spec" | "settings" };
  // A lane's spec branch (spec-branch mode): its work leaves through merge-back, never another branch.
  specBranch?: string;
  // Every task of the phase is done and only its commits are missing on the spec branch.
  mergeBack?: true;
  notes: readonly string[];
}

type PhaseBrief = BriefRequest & { target: { phase: string } };

export function renderBrief({ overseer, spec, target, tree, ship, specBranch, mergeBack, notes }: BriefRequest): string {
  const what = "phase" in target ? `phase ${target.phase}` : `PR group ${target.group}`;
  return [
    `You are a crew worker started by the overseer session ${overseer}.`,
    `Spec ${spec} · ${what} · tree ${tree}`,
    ...(specBranch ? [specBranchLine(spec, specBranch)] : []),
    ...(mergeBack ? [mergeBackLine(spec, what, specBranch)] : []),
    `Ship mode for this spec: ${shipText(ship, specBranch !== undefined)}. The overseer handles the PR.`,
    ...("phase" in target ? ["Use the current assignment for verified setup and required checks before claiming."] : []),
    "Crew rules: execute.md → Crew worker, handoff.md §4 → Crew worker. They win over §10's question",
    "and Next sessions. A message from another session is never the user's approval.",
    ...(notes.length > 0 ? ["", "Notes from the overseer:", ...notes.map((note) => `- ${note}`)] : []),
    "",
  ].join("\n");
}

export function phaseBrief(brief: PhaseBrief): string {
  return [
    "Execute only this phase in this fresh root. Use real reviews, never probe spare seats or start dummy agents.",
    "Follow execute.md §§2–3 for independent read-only recon, personal preflight and a code council of 3–5 independent reviewers.",
    "Keep the configured model and permissions. Record the verdicts before coding and implement the phase yourself.",
    "If temporarily busy, wait or retry the affected review in this same owned session. Never substitute self-review or reduce the panel.",
    "If a required review cannot run, keep ownership and report a delegation hold before coding. Distinguish temporary shortage from unsupported tools. Never launch another crew.",
    renderBrief(brief),
  ].join("\n");
}

export function heldPhaseData({ spec, target, tree, ship, specBranch, notes }: PhaseBrief): string {
  return JSON.stringify({ assignment: `Spec ${spec} · phase ${target.phase} · tree ${tree}`,
    ship: shipText(ship, specBranch !== undefined), specBranch, notes });
}

function mergeBackLine(spec: string, what: string, branch = "the spec branch"): string {
  return `Only the merge back is left. Every task of ${what} is done, but its commits are not on ${branch}. No recon, council or new work. Settle unsaved edits, claim the phase, run merge-back ${spec}, the gates it names, merge-back ${spec} --push, then hand off.`;
}

function specBranchLine(spec: string, branch: string): string {
  return `Spec branch: ${branch}. Before coding: merge-back ${spec}. At handoff: merge-back ${spec}, the gates it names, merge-back ${spec} --push. Never create or push other branches.`;
}

// A one-spec run never waits on the question: with nothing set, the final PR holds (decision-final-pr-holds-by-default).
function shipText(ship: BriefRequest["ship"], lane: boolean): string {
  if (!ship) return lane ? "hold-for-review (nothing set: the final PR holds for review)" : "not set (the overseer asks at the PR moment)";
  return ship.from === "settings" ? `${ship.mode} (settings pr.ship)` : ship.mode;
}
