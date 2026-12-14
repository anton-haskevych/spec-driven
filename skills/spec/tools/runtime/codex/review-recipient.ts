import { dirname, join, sep } from "node:path";
import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import { parseJson } from "../../core/json";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession, sameSource } from "../identity";
import { verifyPilotWorkspace } from "../pilot-workspace";
import type { SessionRef, SessionSnapshot } from "../sessions";
import { unchangedCheckout } from "./author-bridge";
import { sessionConnection, type CycleHost } from "./author-review-cycle";
import { ReviewCheck } from "./author-review-check";
import { reservedSelection, reviewInvitation } from "./author-review-plan";
import type { CandidateAssets } from "./candidate";
import { codexIdentity, verifyCodexSession } from "./entry";
import { matchesMessage } from "./interactive-message";
import { readProofFile } from "./launch-witness";
import { pendingPickup, pickupFile, retired, retiredPickup, type Pickup } from "./pickup-state";
import type { PlanningLocation } from "./planning-host";
import { localRunner } from "./planning-publication-git";
import { offered, reviewBinding, reviewInstallation, routePin } from "./planning-review";
import type { ProbeRpc } from "./probe-rpc";
import { publishedPolicy, reviewSource } from "./published-review";
import { ReviewCheckpoint } from "./review-checkpoint";
import { committedReview } from "./review-commit";
import { completeItems } from "./review-delivery";
import { approvedPlan } from "./review-entry-native";
import { reviewerKey } from "./review-evidence";
import { history, requireEvidence } from "./review-history";
import { panelWitness } from "./review-witness";

export type Stage = "deliver" | "reconcile";
export interface DeliveryRequest {
  stage: Stage;
  scope: PlanningLocation;
  args: string[];
  host: CycleHost;
  assets: CandidateAssets;
}

function participants(p: Pickup, own: SessionRef, live: SessionSnapshot, reading: boolean) {
  const { outgoing, successor, cwd } = p;
  requireEvidence(successor && sameSource(own.source, LOCAL_CODEX));
  const ids = [outgoing, successor, ...(reading ? [own.id] : [])];
  requireEvidence(new Set(ids.map(reviewerKey)).size === ids.length && (reading || own.id === successor));
  for (const id of ids) {
    const roots = live.sessions.filter(s => sameSession(s.ref, { source: LOCAL_CODEX, id }));
    const [root] = roots;
    requireEvidence(roots.length === 1 && root && root.cwd === cwd && !root.attention && !root.parent
      && !root.continuation && root.status === (id === own.id ? "busy" : "idle"));
  }
  for (const session of live.sessions) {
    if (sameSource(session.ref.source, LOCAL_CODEX) && ids.includes(session.ref.id)) continue;
    const path = realpathSync(session.cwd);
    if ([cwd, p.original].every(dir => path !== dir && !path.startsWith(dir + sep))) continue;
    requireEvidence(session.status === "idle" && !session.attention && session.parent && !session.continuation
      && session.cwd === cwd && sameSource(session.parent.source, LOCAL_CODEX) && [outgoing, successor].includes(session.parent.id));
  }
}

function retiredReview(request: DeliveryRequest) {
  const { scope, host, args, assets } = request;
  const { cwd, spec } = scope;
  const runner = localRunner(host.runner);
  const git = gitAt(cwd, runner);
  const path = stateDir(git, "planning-publication-" + spec + ".json");
  requireEvidence(path.ok && verifyPilotWorkspace(cwd, scope.legacyProjectDir, runner).ok && offered(scope));
  const saved = parseJson(readProofFile(path.value) ?? "");
  requireEvidence(isRecord(saved) && isRecord(saved.project) && isRecord(saved.project.scope));
  const author = saved.project.scope.author;
  requireEvidence(isRecord(author) && typeof author.id === "string");
  const file = pickupFile(cwd, runner);
  const p = retiredPickup(file, { source: LOCAL_CODEX, id: author.id });
  requireEvidence(p?.publishedPlan && p.successor && p.orientation && p.orientation === p.reviewTurn
    && p.root === assets.root && !pendingPickup(file) && !retired(file, { source: LOCAL_CODEX, id: p.successor }));
  const binding = reviewBinding(scope, args, p);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  requireEvidence(binding && head.ok);
  const delivery = parseJson(readProofFile(file + ".publish-" + head.value) ?? "");
  const legacy = request.stage === "reconcile" && isRecord(delivery) && !("review" in delivery);
  const record = committedReview(p, runner, head.value, legacy ? "findings-only" : "applied");
  requireEvidence(record.ok);
  return { legacy, p, file, common: dirname(file), runner, binding, artifact: record.value, reviewedAt: head.value };
}

async function readerSelection(rpc: ProbeRpc, p: Pickup, id: string) {
  const turns = await history(rpc, p, id, "reader");
  const turn = turns[0];
  requireEvidence(turns.length === 1 && turn && turn.final === undefined && matchesMessage(turn.items[0]?.content, [
    { type: "text", text: "review " + p.spec }, { type: "skill", name: "spec", path: join(p.root, "skills/spec/SKILL.md") },
  ]));
  await completeItems(rpc, id, turn);
}

async function observed(request: DeliveryRequest, rpc: ProbeRpc, endpoint: string, id: string) {
  const { stage, assets, args } = request;
  const { legacy, p, binding, runner, file, common, reviewedAt, artifact } = retiredReview(request);
  const check = new ReviewCheck();
  const installed = reviewInstallation(assets, LOCAL_CODEX);
  requireEvidence(p.successor && routePin(args, p.cwd, endpoint, installed) === p.reviewRoute);
  const catalog = await check.installed("reviewer-catalog", rpc, p, installed.skill);
  requireEvidence(catalog.ok && catalog.value.root === p.root && catalog.value.version === assets.version);
  if (stage === "reconcile") await readerSelection(rpc, p, id);
  const source = reviewSource(p, endpoint, runner);
  const selection = await reservedSelection(rpc, endpoint, p, check);
  requireEvidence(source && selection);
  const draft = reviewInvitation(gitAt(p.cwd, runner), p.spec, p.head, { ...selection, reviewRoute: p.reviewRoute });
  requireEvidence(draft);
  await approvedPlan(rpc, p, draft.prompts, source, legacy);
  const turns = await history(rpc, p, p.successor, stage === "deliver" ? "owner" : "published", legacy);
  const answer = legacy ? turns.pop() : undefined;
  if (answer) await completeItems(rpc, p.successor, answer);
  const question = turns.at(-1);
  requireEvidence(question && (stage === "reconcile" || (answer ?? question).final === undefined));
  const witness = await panelWitness(rpc, p, turns);
  const checkpoint = new ReviewCheckpoint(file, binding.pin);
  const proof = checkpoint.delivery(p, reviewedAt, witness, false);
  const { plan } = source;
  return { legacy, common, file, p, plan, reviewedAt, artifact, proof, instance: binding.instance,
    questionTurn: question.id, final: question.final, answer: answer && { id: answer.id, input: answer.input, message: answer.items[0]?.id } };
}

export type Observed = Awaited<ReturnType<typeof observeReview>>;

export async function observeReview(request: DeliveryRequest) {
  const { host, assets, scope, stage } = request;
  const deps = { ...host, assets };
  const own = codexIdentity(scope.revision, deps);
  requireEvidence(own.ok);
  const native = await verifyCodexSession(scope.cwd, own.value, deps);
  requireEvidence(native.ok && native.value.endpoint);
  const rpc = await sessionConnection(host)(native.value.endpoint);
  requireEvidence(rpc.ok);
  try {
    const value = await observed(request, rpc.value, native.value.endpoint, own.value.id);
    participants(value.p, own.value, native.value.snapshot, stage === "reconcile");
    return value;
  } finally { rpc.value.close(); }
}

export function currentReview(request: DeliveryRequest, checked: Observed, destination: string) {
  const { p, plan, reviewedAt, artifact } = checked;
  const current = retiredReview(request);
  return isDeepStrictEqual(p, current.p) && current.binding.instance === checked.instance
    && current.reviewedAt === reviewedAt && isDeepStrictEqual(current.artifact, artifact)
    && unchangedCheckout(plan.project.scope, reviewedAt, current.runner)
    && !publishedPolicy(plan, destination)(request.scope, { kind: "local-pilot", mode: "review", spec: p.spec }, current.runner);
}
