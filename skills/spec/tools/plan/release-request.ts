import { isDeepStrictEqual } from "node:util";
import { aboutOf } from "../questions/question-doc";
import { NETWORK } from "../core/remote-push";
import { pinDefault } from "../publish/snapshot";
import { samePhase } from "../core/phase-title";
import { prClaimGroup } from "../claims/pr-claim";
import { gitAt, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import type { Runner } from "../core/run";
import type { Seamed } from "../core/git-seams";
import { mayStart, type Held, type ReleaseReading, type Start } from "../crew/rules/release-hold";
import { loadSettings } from "../playbook/settings";
import { supportsSpecLayout } from "../record/layout";
import { gitRecordReadPort } from "../record/read";
import { type PrDoc } from "./docs/pr-doc";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import { shipsAloneIn } from "./docs/spec-branch-rules";
import { specDocPath } from "./kinds";
import { FILES_ONLY, mergeTimesAt, readPlans, type PlanSource } from "./read-plans";
import type { JoinedPlan } from "./state-source";

export interface ReleaseRead {
  plans?: PlanSource;
  offline?: true;
  release: ReleaseReading;
  // As origin has it, or as last confirmed when the release is unread.
  plan?: JoinedPlan;
  docs: readonly PrDoc[];
}

const NOTHING: ReleaseRead = { release: undefined, docs: [] };

// Always from origin: a copy can be older than the request. Without an answer only a spec that is known to have a
// shared branch or a release is held.
export function readRelease(projectDir: string, git: Git, deps: Seamed & { runner?: Runner }, spec: string): ReleaseRead {
  const read = gitRecordReadPort(git, deps);
  if (!read || (!loadSettings(projectDir, deps.runner).board.record && read.trackingTip() === undefined && read.shared()?.view?.tip.kind !== "at")) return NOTHING;
  const plans = readPlans(read, { from: "origin", now: new Date() }, mergeTimesAt(git));
  const { record, joined, prs } = plans.published ?? plans;
  if (record.kind !== "read") return record.kind === "none" && !record.problem ? NOTHING : { release: "unread", docs: [] };
  const plan = joined(spec);
  if (!plan) return record.view.version(specDocPath(spec)) === undefined ? { ...NOTHING, plans } : { release: "unread", docs: [] };
  const known = { plan, plans, docs: prs(spec) ?? [] };
  if (!record.live) return { ...known, offline: true, release: plan.spec.specBranch || plan.spec.release ? "unread" : undefined };
  return { ...known, release: supportsSpecLayout(plan.spec.layout) ? plan.spec.release : "unread" };
}

// Why this phase may not start now, by the board on origin. For a claim it is asked once origin has it: a release is written first and reads the
// claims then, so one of the two sees the other.
interface Selection {
  spec: string;
  phase: string;
  claim: Start["claim"];
  selected?: JoinedPlan;
  verify?(plans: PlanSource): string | undefined;
  fileBase?: { branch: string; tip: string };
}

function subject(plan: JoinedPlan, id: string) {
  const phase = plan.phases.find(p => samePhase(p.id, id));
  const questions = plan.questions?.filter(q => aboutOf(q.about)?.phase === phase?.id) ?? [];
  return { phase, questions };
}

// The same by what this computer knows. The sender asks origin once the claim is there.
export function knownHold(plans: PlanSource, { spec, phase, claim }: Pick<Selection, "spec" | "phase" | "claim">): Held | undefined {
  const plan = (plans.published ?? plans).joined(spec);
  const answer = mayStart(plan && !supportsSpecLayout(plan.spec.layout) ? "unread" : plan?.spec.release, { ...startOf(plan, phase), claim });
  return answer === "yes" ? undefined : answer;
}

export function startHold(projectDir: string, deps: Seamed & { runner: Runner }, selection: Selection): Held | undefined {
  const { spec, phase, claim, selected, fileBase } = selection;
  const git = gitAt(projectDir, deps.runner);
  const { release, plan, offline, plans } = readRelease(projectDir, git, deps, spec);
  const answer = mayStart(release, { ...startOf(plan, phase), claim });
  if (answer !== "yes") return answer;
  if (prClaimGroup(phase)) return;
  const changed = { reason: "The selected work changed. Read the current phase before starting." };
  if (selected) {
    if (!plan || offline) return { reason: "Cannot confirm the selected work on origin", unread: true };
    const current = subject(plan, phase);
    if (!current.phase || current.phase.retired || !isDeepStrictEqual(subject(selected, phase), current)) return changed;
  }
  if (selection.verify && (selected || fileBase)) {
    const reason = selection.verify(plans?.published ?? plans ?? FILES_ONLY);
    if (reason) return { reason };
  }
  if (fileBase) {
    if (plan) return changed;
    const ref = "refs/heads/" + fileBase.branch;
    const head = networkGit(git).out(["ls-remote", "--refs", "origin", ref], NETWORK);
    if (head.ok && head.value === fileBase.tip + "\t" + ref) return;
    const latest = pinDefault(git, fileBase.branch);
    if (!latest.ok) return { reason: latest.reason, unread: true };
    if (latest.value !== fileBase.tip && git.run(["diff", "--quiet", fileBase.tip, latest.value, "--",
      "docs/specs/" + spec + "/revision.json", ":(glob)*/docs/specs/" + spec + "/revision.json"]).code) return changed;
  }
}

// `id` is a phase, or `pr-<group>` for the worker of a PR.
export function startOf(plan: JoinedPlan | undefined, id: string): Omit<Start, "claim"> {
  const group = prClaimGroup(id);
  const phase = plan?.phases.find((each) => each.id === id);
  const pr = group ?? phase?.pr;
  // The merge takes the shared branch off the spec. The seal still knows which groups ship alone.
  const alone = plan?.spec.specBranch ?? plan?.spec.release?.sealed;
  const free = (group === undefined && phase?.code === false) || shipsAloneIn(alone, pr);
  return { phase: id, integrating: !free, who: group?.toLowerCase() === DEFAULT_PR_GROUP ? "sitter" : "other" };
}
