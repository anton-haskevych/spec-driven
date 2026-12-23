import { readFileSync } from "node:fs";
import type { Runner } from "../../core/run";
import { ghClient } from "../gh";
import { HOLD_LABEL } from "../checks/rollup";
import { resolvePr } from "../resolve";
import { ghWrites } from "./gh-writes";
import { phasesToShip, uncoveredTasks } from "../../plan/delivery-history";
import { carriedPhases } from "../../plan/release-phases";
import { plansOnDemandAt, type SpecPlans } from "../../plan/read-plans";
import { resolveSpec } from "../../core/spec-folders";
import { specOfBranch } from "../../trees/naming";
import { phasesOnBranch, specLayout } from "../groups";
import { reviewPhase, withPhaseSections, type ReviewPhase } from "../how-to-review";

const HOLD_LABEL_DESCRIPTION = "Green; waiting for a human review before merge";
const SECTION_HEADING = "## How to review";

export interface HoldRequest {
  target: readonly string[];
  howToReview: string;
}

export interface HoldDeps {
  runner: Runner;
}

export function holdPr(projectDir: string, request: HoldRequest, deps: HoldDeps): string {
  const plans = plansOnDemandAt(projectDir, deps, new Date());
  const resolved = resolvePr(ghClient(projectDir, deps.runner), projectDir, request.target, plans);
  if (!resolved.ok) return `pr hold: ${resolved.reason}`;
  const { number, state, headRefName } = resolved.value.view;
  if (state !== "OPEN") return `pr hold: #${number} is ${state.toLowerCase()}`;

  const writes = ghWrites(projectDir, deps.runner);
  const body = writes.body(number);
  if (!body.ok) return `pr hold: ${body.reason}`;
  const section = withHeading(withPhaseSections(readFileSync(request.howToReview, "utf8"), branchPhases(projectDir, plans, headRefName)));
  const written = writes.setBody(number, withHowToReview(body.value, section));
  if (!written.ok) return `pr hold: ${written.reason}`;
  const labelled = writes.label(number, HOLD_LABEL, HOLD_LABEL_DESCRIPTION);
  if (!labelled.ok) return `pr hold: ${labelled.reason}`;
  return `Held: #${number} · label ${HOLD_LABEL} · How to review in the PR`;
}

// One section per phase the PR ships, without what an earlier one carried: its Outcome, files to touch and, on the record, its commits.
function branchPhases(projectDir: string, plans: SpecPlans, branch: string): ReviewPhase[] {
  const name = specOfBranch(branch);
  const spec = name === undefined ? undefined : resolveSpec(projectDir, name);
  if (spec === undefined || typeof spec === "string") return [];
  const joined = plans.joined(spec.name);
  const layout = specLayout(plans.state(spec), joined?.spec.specBranch);
  return phasesToShip(carriedPhases(phasesOnBranch(layout, branch), layout.finalPr?.head === branch ? joined?.spec : undefined), joined, plans.prs(spec.name)).map((phase) => {
    const doc = joined?.phases.find((each) => each.id === phase.id);
    return reviewPhase(phase, doc?.merges?.length ? uncoveredTasks(doc) : (doc?.tasks ?? []));
  });
}

// A rerun replaces the section instead of adding a second one.
export function withHowToReview(body: string, section: string): string {
  const lines = body.trimEnd().split("\n");
  const start = lines.findIndex((line) => line.trim() === SECTION_HEADING);
  const sectionText = section.trimEnd();
  if (start === -1) return body.trim() ? `${body.trimEnd()}\n\n${sectionText}\n` : `${sectionText}\n`;
  const nextHeading = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  const before = lines.slice(0, start).join("\n");
  const after = nextHeading === -1 ? "" : `\n\n${lines.slice(nextHeading).join("\n")}`;
  return `${before}${before ? "\n" : ""}${sectionText}${after}\n`;
}

function withHeading(text: string): string {
  return text.trimStart().startsWith(SECTION_HEADING) ? text : `${SECTION_HEADING}\n${text}`;
}
