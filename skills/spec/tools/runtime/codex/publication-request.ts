import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { prepRefusal } from "../planning";
import { runAuthorBridge, type AuthorDeps } from "./author-bridge";
import { sessionConnection, type CycleHost } from "./author-review-cycle";
import { reviewInvitation } from "./author-review-plan";
import { inspectCandidate } from "./candidate";
import { pendingPickup, pickupFile, retired } from "./pickup-state";
import { planningSelection } from "./planning-entry-native";
import { withPlanningHost, type PlanningLocation } from "./planning-host";
import { localRunner } from "./planning-publication-git";
import { presentation } from "./planning-presentation";
import { authorInvitation, offered, reviewInstallation, routePin } from "./planning-review";
import { spinOff } from "./planning-spin-off";
import type { PlanningTransition } from "./planning-transition";

const blocked = { ok: false, reason: "Verify the approved file plan and original author. Preserve both checkouts." } as const;
type Stage = "deliver" | "reconcile";

async function authorPlan(transition: PlanningTransition, deps: AuthorDeps & { args: string[] }, replies: number | { firstTurn: string }) {
  const selected = await planningSelection(transition, deps, "prep", replies);
  if (!selected || !offered(transition)) return;
  const { cwd, spec, head, legacyProjectDir } = transition;
  const file = pickupFile(cwd, deps.runner);
  if (pendingPickup(file) || retired(file, selected.scope.author)) return;
  const git = gitAt(cwd, deps.runner);
  const installation = reviewInstallation(deps.assets, selected.scope.author.source);
  const reviewRoute = routePin(deps.args, cwd, selected.endpoint, installation);
  const plan = reviewInvitation(git, spec, head, { ...selected, reviewRoute });
  if (!plan || plan.prompts.length !== 3) return;
  if (typeof replies === "number") {
    if (!presentation(selected.scope, plan.invitation)?.project) return;
    const original = gitAt(legacyProjectDir, deps.runner);
    if (prepRefusal(original, git, "docs/specs/" + spec, "create", plan.prepHead)) return;
    spinOff(selected.scope, deps.runner, plan.prepHead, selected.fresh);
  }
  return plan.prompts;
}

async function publish(location: PlanningLocation, host: CycleHost, stage: Stage, args: string[]): Promise<Result<string>> {
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok || assets.value.revision !== location.revision || host.cwd !== location.cwd) return blocked;
  const runner = localRunner(host.runner);
  const head = gitAt(location.cwd, runner).out(["rev-parse", "--verify", "HEAD"]);
  if (!head.ok) return blocked;
  const transition: PlanningTransition = { ...location, head: head.value, step: "invite-review" };
  const deps = { ...host, args, runner, assets: assets.value, connectAuthor: sessionConnection(host) };
  if (stage === "reconcile") return runAuthorBridge({ action: "reconcile", transition, async verify(plan) {
    const firstTurn = plan.evidence.decisions[0]!.questionTurn;
    const prompts = await authorPlan(transition, deps, { firstTurn });
    return isDeepStrictEqual(prompts, plan.evidence.decisions.map(({ userText, ...prompt }) => prompt));
  } }, deps);
  const prompts = await authorPlan(transition, deps, 3);
  return prompts ? runAuthorBridge({ action: "prepare", transition, prompts }, deps) : blocked;
}

export async function requestPublication(args: string[], input: Record<string, unknown>): Promise<Result<string>> {
  const { stage } = input;
  if (!isDeepStrictEqual(input, { action: "publish-plan", stage })
    || (stage !== "question" && stage !== "deliver" && stage !== "reconcile")) return blocked;
  if (stage === "question") return authorInvitation(args, { action: "review", stage }, true);
  const result = await withPlanningHost(args, location => location, (location, host) => publish(location, host, stage, args));
  if (!result?.ok) return result ?? blocked;
  return { ok: true, value: "Verified published file plan at " + result.value + ". Review still pending." };
}
