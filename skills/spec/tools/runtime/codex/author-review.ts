import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { verifyPilotWorkspace } from "../pilot-workspace";
import { planningRefusal, prepRefusal } from "../planning";
import { projectAt, bindPlanningAuthor, runAuthorBridge, type AuthorDeps } from "./author-bridge";
import { reviewAssignments, type ResumeReview } from "./author-review-assignments";
import { describeGaps, ReviewCheck } from "./author-review-check";
import { reservedSelection, reviewInvitation } from "./author-review-plan";
import { inspectCandidate } from "./candidate";
import { codexIdentity, runCodexEntry, verifyCodexSession } from "./entry";
import { connectPickup } from "./pickup-native";
import { pendingPickup, pickupFile, pinCheckout, retired } from "./pickup-state";
import { checkPlanningCommit } from "./planning-commit";
import { present, presentation } from "./planning-presentation";
import { cleanBase } from "./planning-entry-local";
import { planningSelection } from "./planning-entry-native";
import { currentProject, localRunner, planningSnapshot } from "./planning-publication-git";
import { spinOff } from "./planning-spin-off";
import type { PlanningTransition } from "./planning-transition";
import { publishedPolicy, publishedSelection } from "./published-review";
import { probeCodex } from "./probe";
import { runReviewEntry } from "./review-entry";
import { independentSuccessor } from "./review-assignment";
import type { ReviewLaunch } from "./review-launch";
import { connectReadOnly } from "./transport";

type Host = NonNullable<Parameters<typeof runReviewEntry>[1]> & {
  invitation?: Omit<ReviewLaunch, "confirmed"> & { shared?: boolean; bound(): boolean };
};
type Request = { spec: string; legacyProjectDir: string; action: "ask" | "confirm" | "handoff" };
type Review = Awaited<ReturnType<typeof runReviewEntry>>;

const changed = { ok: false, reason: "Cannot verify this local plan and its approvals. Preserve the checkout and any review reservation." } as const;
const candidate = () => inspectCandidate(join(import.meta.dir, "../../../../.."));

function nativeHost(): Host {
  const now = () => new Date().toISOString();
  return {
    cwd: realpathSync(process.cwd()), env: process.env, runner: systemRunner, connect: connectPickup, now,
    observe: request => probeCodex(request, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: now() }),
  };
}

function validRequest(request: Request) {
  const { action, spec, legacyProjectDir } = request;
  return (action === "ask" || action === "confirm" || action === "handoff") && typeof spec === "string" && SPEC_NAME.test(spec)
    && Object.keys(request).every(k => ["action", "spec", "legacyProjectDir"].includes(k))
    && realpathSync(legacyProjectDir) === legacyProjectDir;
}

async function approvedInvitation(request: Request, host: Host) {
  const { action, spec, legacyProjectDir } = request;
  const { cwd } = host;
  const assets = candidate();
  const runner = localRunner(host.runner);
  const workspace = verifyPilotWorkspace(cwd, legacyProjectDir, runner);
  if (!assets.ok || !workspace.ok || workspace.value !== cwd) return changed;
  const { revision } = assets.value;
  const git = gitAt(cwd, runner);
  const base = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!base.ok) return changed;
  const head = base.value;
  const ask = action === "ask";
  const transition: PlanningTransition = { spec, cwd, legacyProjectDir, head, revision, step: ask ? "create" : "invite-review" };
  const deps: AuthorDeps = { ...host, assets: assets.value, runner, connectAuthor: host.connect };
  return selectInvitation(request, host, transition, deps);
}

async function selectRoute(transition: PlanningTransition, deps: AuthorDeps, route: Host["invitation"], ask: boolean) {
  const local = await planningSelection(transition, deps, "prep", ask ? 2 : 3);
  if (!local) return;
  if (ask) return { ...local, publication: undefined };
  const { cwd, spec, head } = transition;
  const candidate = reviewInvitation(gitAt(cwd, deps.runner), spec, head, { ...local, reviewRoute: route?.pin });
  const proof = candidate && presentation(local.scope, candidate.invitation);
  if (!proof) return;
  if (!proof.project) return { ...local, publication: undefined };
  if (route) return publishedSelection(transition, deps, route.pin, local);
}

async function selectInvitation(request: Request, host: Host, transition: PlanningTransition, deps: AuthorDeps) {
  const { cwd, legacyProjectDir, spec, head } = transition;
  const { runner } = deps;
  const { action } = request;
  const ask = action === "ask";
  const git = gitAt(cwd, runner);
  const select = () => selectRoute(transition, deps, host.invitation, ask);
  const selected = await select();
  if (!selected) return changed;
  const { scope, endpoint, publication } = selected;
  const file = pickupFile(cwd, runner);
  const pending = pendingPickup(file);
  if (retired(file, scope.author) || (pending && (action !== "handoff" || pending.mode !== "review" || pending.outgoing !== scope.author.id
    || pending.spec !== spec || pending.head !== head))) return changed;
  const route = host.invitation && { ...host.invitation, publishedPlan: publication?.plan.publish };
  if (pending && pending.publishedPlan !== publication?.plan.publish) return changed;
  if (route && (route.endpoint !== endpoint || !route.current() || !isDeepStrictEqual(route.expected, pending)
    || (pending && pending.reviewRoute !== route.pin))) return changed;
  const plan = reviewInvitation(git, spec, head, { ...selected, reviewRoute: route?.pin });
  if (!plan) return changed;
  const { prompts, prepHead, invitation } = plan;
  const policy = publication ? publishedPolicy(publication.plan) : planningRefusal;
  const original = gitAt(legacyProjectDir, runner);
  const prepCurrent = () => {
    if (prepRefusal(original, git, "docs/specs/" + spec, "create", prepHead)) return false;
    // Publication verified the seed against its original main.
    if (!publication) spinOff(scope, runner, prepHead, selected.fresh);
    return true;
  };
  const bound = await bindPlanningAuthor(transition, prompts, deps);
  if (!bound.ok || bound.value.endpoint !== endpoint || !isDeepStrictEqual(bound.value.scope, scope)) return changed;
  const current = async () => {
    if ((route && !route.current()) || !isDeepStrictEqual(selected, await select())) return false;
    if (publication) return prepCurrent() && checkPlanningCommit(publication.plan.evidence, head, runner, { policy }).ok;
    const decisions = await bound.value.deps.readUserDecisions();
    if (!decisions.ok || !prepCurrent()) return false;
    if (!ask) return checkPlanningCommit(decisions.value, head, runner).ok;
    return !pendingPickup(file) && cleanBase(git, scope, head)
      && !planningRefusal(transition, { kind: "local-pilot", mode: "review", spec }, runner);
  };
  return { ok: true, scope, endpoint, file, pending, route, transition, deps, prompts, invitation, prepCurrent, current, policy } as const;
}

type Invitation = Extract<Awaited<ReturnType<typeof approvedInvitation>>, { ok: true }>;

async function offerReview({ current, scope, route, invitation, deps, endpoint, transition }: Invitation) {
  if (!await current()) return changed;
  const project = route?.shared ? projectAt(scope, deps.runner, endpoint) : undefined;
  if (project && (!project.ok || !currentProject(project.value, deps.runner, transition.head))) return changed;
  const snapshot = project && planningSnapshot(project.value, deps.runner, transition.head, presentation(scope, invitation)?.publish);
  if (snapshot && (!snapshot.ok || !await current())) return changed;
  const question = present(scope, invitation, project?.value, snapshot?.value.publish);
  return question ? { ok: true, value: question } as const : changed;
}

function deliverInvitation(invite: Invitation, host: Host) {
  const { scope, endpoint, file, pending, route, transition, deps, current } = invite;
  const { cwd, legacyProjectDir, revision, spec, head } = transition;
  const { runner } = deps;
  async function authorizedSend(successor: unknown) {
    const reserved = pendingPickup(file);
    if (pending || reserved?.mode !== "review" || reserved.outgoing !== scope.author.id
      || reserved.spec !== spec || reserved.head !== head || reserved.cwd !== cwd
      || reserved.original !== legacyProjectDir || reserved.root !== scope.root || reserved.revision !== revision
      || reserved.publishedPlan !== route?.publishedPlan || reserved.reviewRoute !== route?.pin
      || reserved.successor !== successor || reserved.orientation || reserved.reviewTurn !== undefined) return false;
    // Recheck the receipt after asynchronous approval reads.
    return await current() && verifyPilotWorkspace(cwd, legacyProjectDir, runner).ok
      && pickupFile(cwd, runner) === file && isDeepStrictEqual(reserved, pendingPickup(file));
  }
  return runCodexEntry({ cwd, legacyProjectDir, revision, request: { mode: "review", name: spec }, continueAt: head }, {
    ...deps, checkPlanning: invite.policy,
    reviewLaunch: route && { ...route, confirmed: async p => await current() && route.bound()
      && isDeepStrictEqual(pendingPickup(file), p) },
    async connectReview(path) {
      if (path !== endpoint) return changed;
      const connection = await host.connect(path);
      if (!connection.ok) return connection;
      const rpc = connection.value;
      return { ok: true, value: {
        close: () => rpc.close(),
        async request(method, params) {
          if ((method === "thread/start" || method === "turn/start") && !await authorizedSend(params.threadId)) return changed;
          return rpc.request(method, params);
        },
      } };
    },
  });
}

export async function requestAuthorReview(input: Request, host: Host = nativeHost()): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (!validRequest(request)) return changed;
    const { action } = request;
    const invite = await approvedInvitation(request, host);
    if (!invite.ok) return invite;
    const { pending, transition, deps, prompts, prepCurrent, current } = invite;
    if (action === "ask") return await offerReview(invite);
    if (invite.route?.publishedPlan) {
      if (!await current()) return changed;
      if (action === "confirm") return { ok: true, value: "Published plan verified. Review not launched." };
    } else if (!pending) {
      const verified = await runAuthorBridge({ action: "verify", transition, prompts }, deps);
      if (!verified.ok) return verified;
      if (!prepCurrent()) return changed;
      if (action === "confirm") return await current() ? verified : changed;
    } else if (!await current()) return changed;
    if (action !== "handoff") return changed;

    return await deliverInvitation(invite, host);
  } catch { return changed; }
}

export async function resumeAuthorReview(input: ResumeReview, host: Host = nativeHost()): Promise<Review> {
  const check = new ReviewCheck();
  const blocked = (): Review => ({ ...check.refusal(), kind: "blocked", seats: [], batches: [], reports: [], rows: [] });
  try {
    const step = structuredClone(input);
    if (Object.keys(step).some(k => !["spec", "slots", "attempted", "projectCouncil", "council", "synthesis"].includes(k))
      || typeof step.spec !== "string" || !SPEC_NAME.test(step.spec)) return blocked();
    check.stage = "package";
    const assets = candidate();
    if (!assets.ok) return blocked();
    const { cwd } = host;
    const runner = localRunner(host.runner);
    check.stage = "reservation";
    const p = pendingPickup(pickupFile(cwd, runner));
    if (p?.mode !== "review" || p.spec !== step.spec || p.cwd !== cwd || p.root !== assets.value.root
      || p.revision !== assets.value.revision || !p.successor || p.reviewTurn === null) return blocked();
    check.stage = "checkout";
    const recovered = host.checkpoint?.checkout(p, runner, step.synthesis?.commit);
    if (!host.checkpoint && !pinCheckout(p, runner).ok) return blocked();
    check.stage = "reviewer-identity";
    const deps = { ...host, runner, assets: assets.value };
    const own = codexIdentity(p.revision, deps);
    if (!own.ok || own.value.id !== p.successor || !independentSuccessor(p.successor, p.outgoing, p.idleChildren)) return blocked();
    check.stage = "discovery";
    const native = await verifyCodexSession(cwd, own.value, deps);
    if (!native.ok || !native.value.endpoint) return blocked();
    check.stage = "connection";
    const endpoint = native.value.endpoint;
    const connection = await host.connect(endpoint);
    if (!connection.ok) return blocked();
    const rpc = connection.value;
    const read = async () => {
      const selection = await reservedSelection(rpc, endpoint, p, check);
      if (!selection) return;
      check.stage = "plan-reconstruction";
      const plan = reviewInvitation(gitAt(cwd, runner), p.spec, p.head, { ...selection, reviewRoute: p.reviewRoute });
      if (!plan) return;
      const assignments = await reviewAssignments(rpc, p, own.value, native.value.snapshot.sessions, step, check);
      if (assignments) return { assignments, prompts: plan.prompts };
    };
    const observed = await read().finally(() => rpc.close());
    if (!observed) return blocked();
    check.stage = "panel";
    const { spec, slots, projectCouncil, council, synthesis } = step;
    const result = await runReviewEntry({ spec, slots, projectCouncil, council, synthesis, ...observed, head: p.head, revision: p.revision },
      { ...host, runner, recovered, connect: async path => path === endpoint ? host.connect(path) : changed });
    return describeGaps(result);
  } catch { return blocked(); }
}
