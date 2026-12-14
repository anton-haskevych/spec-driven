import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { localPlanningRefusal, type planningRefusal } from "../planning";
import { projectAt, publishedAuthorPlan, savedSnapshot, type AuthorDeps } from "./author-bridge";
import { reviewInvitation } from "./author-review-plan";
import type { Pickup } from "./pickup-state";
import { accepted, presentation } from "./planning-presentation";
import { planningApproval } from "./planning-decisions";
import { checkReceipts } from "./planning-decisions-native";
import { planningSelection } from "./planning-entry-native";
import { publicationReceipt, publicationReceipts, type PreparedPlan } from "./planning-publication";
import { atDestination, publicationAuthor } from "./planning-publication-git";
import type { PlanningTransition } from "./planning-transition";

export interface PublishedReview {
  plan: PreparedPlan;
  publicationTurn: string;
}

export function launchApproval({ plan, publicationTurn }: PublishedReview, legacy = false) {
  if (!legacy) {
    const { scope, defaultBranch, origin } = plan.project;
    return { question: [
      "Published plan for " + scope.spec + " at " + plan.publish + ".",
      "A fresh independent Codex review includes council, five specialists, agreed spec corrections and findings.",
      "Deliver only those documents to " + JSON.stringify(origin) + " on " + defaultBranch + ". No implementation.",
    ].join("\n"), reply: "review " + scope.spec };
  }
  return planningApproval(plan.project.scope, { step: "invite-review", subject: plan.head, questionTurn: publicationTurn,
    proposal: "Launch one fresh independent reviewer for published plan " + plan.publish
      + " using the approved route. Findings require separate publication approval.\n" + plan.evidence.decisions[2]!.proposal });
}

export function reviewReceipts(source: PublishedReview, turn: string, legacy = false) {
  const { plan, publicationTurn } = source;
  const decision = plan.evidence.decisions.at(-1)!;
  if (presentation(plan.project.scope, decision)) {
    if (turn !== decision.turn || accepted(plan.project.scope, decision, decision.userText) !== "review")
      throw Error("No independent review selected");
    return publicationReceipts(plan, publicationTurn);
  }
  return [...publicationReceipts(plan, publicationTurn), {
    questionTurn: publicationTurn, turn, ...launchApproval(source, legacy),
  }];
}

export async function publishedSelection(input: PlanningTransition, host: AuthorDeps, pin: string,
  selected: NonNullable<Awaited<ReturnType<typeof planningSelection>>>) {
  const transition = { ...input, step: "invite-review" } as const;
  const source = await publishedAuthorPlan(transition, host);
  if (!source || source.endpoint !== selected.endpoint || !source.plan.author) return;
  const { plan, publicationTurn } = source;
  const draft = reviewInvitation(gitAt(input.cwd, host.runner), input.spec, input.head, { ...selected, reviewRoute: pin });
  if (!draft || selected.turns[3] !== publicationTurn ||
    !isDeepStrictEqual(draft.prompts, plan.evidence.decisions.map(({ userText, ...prompt }) => prompt))) return;
  const connection = await host.connectAuthor(source.endpoint);
  if (!connection.ok) return;
  try {
    const receipts = reviewReceipts(source, selected.turns[3]!);
    await checkReceipts(connection.value, selected.scope, receipts);
    return { ...selected, publication: { plan, publicationTurn } };
  } finally { connection.value.close(); }
}

// The reviewer observes the idle author. The active author gate remains
// mandatory for launching and for the original plan publication.
export function reviewSource(p: Pickup, endpoint: string, runner: Runner): PublishedReview | undefined {
  const { cwd, original, root, revision, spec, head } = p;
  const scope = { cwd, original, root, revision, spec, author: { source: LOCAL_CODEX, id: p.outgoing } };
  const git = gitAt(cwd, runner);
  const file = stateDir(git, "planning-publication-" + spec + ".json");
  if (!file.ok || !p.publishedPlan || !p.reviewRoute) return;
  const snapshot = savedSnapshot(file.value, scope, head);
  if (!snapshot || !isRecord(snapshot.saved)) return;
  const { plan, receipt, saved: { turn } } = snapshot;
  const project = projectAt(scope, runner, endpoint);
  if (!project.ok || !isDeepStrictEqual(project.value, plan.project) || typeof turn !== "string"
    || plan.publish !== p.publishedPlan || receipt !== publicationReceipt(plan, turn, "published")
    || !plan.author || publicationAuthor(git, head, plan.publish) !== plan.author
    || !git.out(["diff", "--quiet", head, plan.publish, "--", "docs/specs/" + spec]).ok) return;
  return { plan, publicationTurn: turn };
}

export function publishedPolicy(plan: PreparedPlan, destination = plan.publish): typeof planningRefusal {
  return (request, target, runner) => {
    const { project } = plan;
    const { cwd, original, spec } = project.scope;
    if (request.cwd !== cwd || request.legacyProjectDir !== original || target.mode !== "review" || target.spec !== spec
      || !atDestination(project, runner, destination)) return "Published plan changed. Preserve the review.";
    return localPlanningRefusal(request, target, runner);
  };
}
