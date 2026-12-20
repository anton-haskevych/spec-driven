import { join } from "node:path";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord, parseFrontmatter } from "../../core/frontmatter";
import { gitAt, runnerName } from "../../core/git";
import { isOffered, ownerOf } from "../../core/people";
import { systemRunner } from "../../core/run";
import { readSpecMeta } from "../../core/spec-meta";
import type { PrivateReviewPorts, ReviewStage } from "../../launch/private-review";
import { runAuthorReviewCycle, type CycleHost } from "./author-review-cycle";
import type { CandidateAssets } from "./candidate";
import { codexIdentity } from "./entry";
import { verifyCodexCaller } from "./verify-session";
import { runInteractiveController } from "./interactive-controller-run";
import { readProofFile } from "./launch-witness";
import { pendingPickup, pickupFile, type Pickup } from "./pickup-state";
import { withPlanningHost, type PlanningLocation } from "./planning-host";
import { localRunner } from "./planning-publication-git";
import { deliverReview, receiverArgs, reviewConnection, reviewStep } from "./planning-review-receiver";
import { ReviewCheckpoint } from "./review-checkpoint";
import { reviewSender } from "./review-launch";
import { socketInstance, writerInstance } from "./writer-instance";

const refused = { ok: false, reason: "Verify the original local author, clean approved plan and separate reviewer. Preserve any reservation." } as const;

export function reviewStage(input: unknown) {
  if (!isRecord(input) || input.action !== "review" || ("host" in input && input.host !== "codex")
    || Object.keys(input).some(key => !["action", "stage", "host"].includes(key))) return;
  const { stage } = input;
  if (stage === "question" || stage === "confirm" || stage === "handoff" || stage === "reconcile") return stage;
}

export function offered({ cwd, spec }: PlanningLocation) {
  const git = gitAt(cwd, localRunner(systemRunner));
  const name = runnerName(git);
  const file = git.out(["show", "HEAD:docs/specs/" + spec + "/CLAUDE.md"]);
  if (!name.ok || !file.ok) return false;
  const fields = parseFrontmatter(file.value);
  if (fields.kind !== "ok") return false;
  const meta = readSpecMeta(fields.data);
  return !meta.stale && !meta.dropped && isOffered(ownerOf(meta), name.value);
}

function receiverBinding(scope: PlanningLocation, args: string[], sendingTo?: string) {
  const file = pickupFile(scope.cwd, systemRunner);
  return reviewBinding(scope, args, pendingPickup(file), sendingTo);
}

export function reviewBinding(scope: PlanningLocation, args: string[], pickup?: Pickup, sendingTo?: string) {
  const file = pickupFile(scope.cwd, systemRunner);
  if (pickup?.mode !== "review" || !pickup.successor || pickup.reviewTurn === null || pickup.spec !== scope.spec
    || pickup.cwd !== scope.cwd || pickup.original !== scope.legacyProjectDir || pickup.revision !== scope.revision
    || !args[1]) return;
  const { orientation, reviewTurn, reviewAck, reviewMessage, ...reservation } = pickup;
  const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
  const path = file + ".review-" + hash(reservation);
  const pin = hash([reservation, args, socketInstance(args[1])]);
  if (sendingTo !== undefined && (sendingTo !== pickup.successor || orientation || reviewTurn
    || !createExclusive(path, pin, crypto.randomUUID()))) return;
  if (readProofFile(path) === pin) return { pin, instance: hash([pin, writerInstance(path)]), pickup };
}

export function reviewInstallation(assets: CandidateAssets, source: PrivateReviewPorts["session"]["source"]) {
  return { ...assets, source, skill: join(assets.root, "skills/spec/SKILL.md") };
}

export function routePin(args: string[], cwd: string, endpoint: string, installation: PrivateReviewPorts["installation"]) {
  const git = gitAt(cwd, localRunner(systemRunner));
  const branch = git.out(["symbolic-ref", "HEAD"]);
  const name = runnerName(git);
  if (!branch.ok || !name.ok || !args[1]) throw Error("Missing review checkout");
  const data = [args, cwd, branch.value, name.value, installation, socketInstance(args[1]), endpoint, socketInstance(endpoint)];
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(data), "hex");
}

function invitationPort(scope: PlanningLocation, args: string[], host: CycleHost, endpoint: string, shared: boolean): PrivateReviewPorts["invite"] {
  return async (stage, installation) => {
    const { spec, legacyProjectDir, cwd } = scope;
    const pin = routePin(args, cwd, endpoint, installation);
    let binding = stage === "reconcile" ? receiverBinding(scope, args) : undefined;
    if (stage === "reconcile" && !binding) return refused;
    const bound = () => !!binding && binding.instance === receiverBinding(scope, args)?.instance;
    const current = () => pin === routePin(args, cwd, endpoint, installation) && offered(scope) && (!binding || bound());
    const action = stage === "question" ? "ask" : stage === "confirm" ? "confirm" : "handoff";
    const result = await runAuthorReviewCycle({ action, spec, legacyProjectDir }, {
      ...host, invitation: { pin, endpoint, shared, expected: binding?.pickup, current, bound, send: reviewSender(endpoint, installation, current) },
      async connect(path) {
        if (path !== endpoint) return refused;
        const native = await host.connect(path);
        if (!native.ok) return native;
        const sending = (receiver?: string) => {
          if (stage !== "handoff" || binding || !current()) return false;
          if (receiver === undefined) return true;
          binding = receiverBinding(scope, args, receiver);
          return !!binding;
        };
        return { ok: true, value: reviewConnection(native.value, args, cwd, sending) };
      },
    });
    if (result.kind === "blocked") return result;
    return result.kind === "pending" ? { ok: true, value: result.message } : refused;
  };
}

function launchArgs(input: unknown, stage: ReviewStage, spec: string) {
  const prefix = stage === "question" ? [] : [stage === "handoff" ? "reply" : stage];
  const host = isRecord(input) && input.host === "codex" ? ["--host", "codex"] : [];
  return [...prefix, "launch", "review", spec, ...host];
}

export async function authorInvitation(args: string[], input: unknown, shared = false) {
  const stage = reviewStage(input);
  if (!stage) return refused;
  const result = await withPlanningHost(args, scope => {
    if (!offered(scope) || (stage !== "reconcile" && pendingPickup(pickupFile(scope.cwd, systemRunner)))) return;
    return scope;
  }, async (scope, host, assets) => {
    const deps = { ...host, assets };
    const own = codexIdentity(scope.revision, deps);
    if (!own.ok) return refused;
    const native = await verifyCodexCaller(scope.cwd, own.value, deps);
    if (!native.ok || !native.value.endpoint) return refused;
    const installation = reviewInstallation(assets, own.value.source);
    const response = await runInteractiveController(launchArgs(input, stage, scope.spec), undefined, undefined, {
      kind: "review", spec: scope.spec, session: own.value, installation,
      invite: invitationPort(scope, args, host, native.value.endpoint, shared),
    });
    if (!response.ok) return response;
    return response.value.kind === "review" ? { ok: true, value: response.value.message } as const : refused;
  });
  return result ?? refused;
}

export async function receivePlanningReview(token: string, input: unknown) {
  const args = receiverArgs(token);
  if (!args) return;
  return withPlanningHost(args, scope => {
    const binding = offered(scope) && receiverBinding(scope, args);
    const step = binding && binding.pickup.reviewTurn && reviewStep(scope, input);
    if (step && binding) return { scope, step, binding };
  }, async ({ scope, step, binding }, host, assets) => {
    const installation = reviewInstallation(assets, host.catalog.source);
    let endpoint: string | undefined;
    const reviewCurrent = () => !!endpoint && offered(scope) && receiverBinding(scope, args)?.instance === binding.instance
      && routePin(args, scope.cwd, endpoint, installation) === binding.pickup.reviewRoute;
    const checkpoint = new ReviewCheckpoint(pickupFile(scope.cwd, systemRunner), binding.pin);
    const result = await runAuthorReviewCycle(step, {
      ...host, reviewCurrent, checkpoint,
      async connect(path) {
        endpoint ??= path;
        if (endpoint !== path || !reviewCurrent()) return refused;
        return host.connect(path);
      },
    });
    if (result.kind === "delegate" && !reviewCurrent()) return;
    return deliverReview(result, input);
  });
}
