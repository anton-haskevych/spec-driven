import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { committedDocuments } from "../../commands/managed-pickup";
import { fullCommit } from "../../core/commit";
import { gitAt, stateDir } from "../../core/git";
import { NETWORK, pushOutcome } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { ClaudeFindingsCheck } from "../claude/review-findings";
import { sameSession } from "../identity";
import { verifyPilotWorkspace } from "../pilot-workspace";
import { codexIdentity, verifyCodexSession } from "./entry";
import { readEntry } from "./managed-entry-intent";
import { withPickup } from "./pickup";
import { pendingPickup, pickupFile, serializePilotWrite } from "./pickup-state";
import { checkPlanningCommit } from "./planning-commit";
import { decisionReceipts } from "./planning-decisions";
import { presentation } from "./planning-presentation";
import { checkReceipts } from "./planning-decisions-native";
import { matchesPlanningStep, type PlanningEvidence } from "./planning-evidence";
import { atDestination, currentProject, localRunner, planningSnapshot, publicationAuthor, type PlanningAuthority } from "./planning-publication-git";
import { committedReview } from "./review-commit";
import { reviewSnapshotMatches } from "./review-publication-git";
import { verifyPlanningTransition, type PlanningDeps, type PlanningTransition } from "./planning-transition";

export type { PlanningAuthority };

export interface PublicationDeps extends PlanningDeps {
  verifyProject(): Result<PlanningAuthority>;
}

export interface PreparedPlan {
  project: PlanningAuthority;
  evidence: PlanningEvidence;
  head: string;
  publish: string;
  files: string[];
  nonce: string;
  author?: string;
}

const changed = { ok: false, reason: "Planning authority, snapshot or approval changed. Preserve both checkouts and verify the current plan." } as const;
const interrupted = { ok: false, reason: "Planning publication may have reached origin. Reconcile the saved publication receipt and remote tip before continuing." } as const;

interface Boundary {
  project: PlanningAuthority;
  deps: PublicationDeps;
  file: string;
  current: (head: string) => boolean;
}

async function withProject<T>(input: PublicationDeps, action: (boundary: Boundary) => Promise<Result<T>>): Promise<Result<T>> {
  try {
    const read = input.verifyProject();
    if (!read.ok) return read;
    const project = structuredClone(read.value);
    const { cwd, original, spec, revision, root, author } = project.scope;
    if (!SPEC_NAME.test(spec)) return changed;
    const runner = localRunner(input.runner);
    const deps = { ...input, runner };
    const workspace = verifyPilotWorkspace(cwd, original, runner);
    if (!workspace.ok || workspace.value !== cwd || !atDestination(project, runner, project.main)) return changed;
    return await withWorkspaceLease(original, runner, async (originalLease) =>
      withWorkspaceLease(cwd, runner, async (pilotLease) => {
        const path = stateDir(gitAt(cwd, runner), "planning-publication-" + spec + ".json");
        if (!path.ok) return path;
        const current = (head: string) => {
          const fresh = input.verifyProject();
          const own = codexIdentity(revision, input);
          return fresh.ok && isDeepStrictEqual(fresh.value, project) && own.ok && sameSession(own.value, author)
            && input.assets.root === root && currentProject(project, runner, head) && originalLease().ok && pilotLease().ok;
        };
        return action({ deps, project, file: path.value, current });
      }));
  } catch { return changed; }
}

function digest(plan: PreparedPlan) {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(plan), "hex");
}

export function publicationReceipt(plan: PreparedPlan, turn: string, state: "pending" | "published") {
  const { project, head, publish } = plan;
  return JSON.stringify({ project, head, publish, turn, digest: digest(plan), state });
}

export function inspectPlanningPublication(plan: PreparedPlan, turn: string, deps: PublicationDeps,
  review?: ClaudeFindingsCheck["local"]): Result<string> {
  try {
    const { project, publish } = plan;
    const { cwd, spec, author, revision } = project.scope;
    const read = deps.verifyProject();
    const own = codexIdentity(revision, deps);
    if (!read.ok || !own.ok || !sameSession(own.value, author) || deps.assets.root !== project.scope.root
      || !SPEC_NAME.test(spec) || !fullCommit(publish)
      || (review ? read.value.main !== review.reviewedAt : ![project.main, publish].includes(read.value.main))
      || !isDeepStrictEqual({ ...read.value, main: project.main }, project)) return changed;
    const runner = localRunner(deps.runner);
    if (plan.author !== undefined && publicationAuthor(gitAt(cwd, runner), plan.head, publish) !== plan.author) return changed;
    const file = stateDir(gitAt(cwd, runner), "planning-publication-" + spec + ".json");
    if (!file.ok) return file;
    const saved = readEntry(file.value);
    if (saved !== publicationReceipt(plan, turn, "pending") && saved !== publicationReceipt(plan, turn, "published")) return changed;
    // The Claude checkout can be exactly one verified findings commit ahead.
    // Only its matching two-parent snapshot may supersede the published plan.
    if (review) {
      const { pickup, reviewedAt, artifact, publishedAt } = review;
      if (saved !== publicationReceipt(plan, turn, "published") || pickup.cwd !== project.scope.original
        || pickup.spec !== spec || pickup.head !== publish) return changed;
      const record = committedReview(pickup, runner, reviewedAt, "applied", "claude");
      if (!record.ok || !isDeepStrictEqual(record.value, artifact)) return changed;
      const git = gitAt(pickup.cwd, runner);
      const path = "docs/specs/" + spec + "/" + artifact.path;
      const documents = committedDocuments(git, pickup.cwd, reviewedAt, [...plan.files, path]);
      if (documents?.get(path) !== artifact.text) return changed;
      if (publishedAt !== undefined && (!fullCommit(publishedAt) || !reviewSnapshotMatches(git,
        { main: publish, head: publish }, reviewedAt, publishedAt))) return changed;
    }
    if (!atDestination(project, runner, review?.publishedAt ?? publish) || saved !== readEntry(file.value)) return interrupted;
    return { ok: true, value: publish };
  } catch { return interrupted; }
}

export function publicationApproval(plan: PreparedPlan) {
  const { project, publish, files, head } = plan;
  const reply = "Publish plan " + digest(plan).slice(0, 16);
  const question = [
    "Publish " + project.scope.spec + " from " + head + " to " + project.origin + " on " + project.defaultBranch + "?",
    ...(plan.author ? ["Git author " + JSON.stringify(plan.author)] : []),
    "Advance " + project.main + " to " + publish + " with only these files",
    ...files.map((file) => "- " + file),
    "To confirm, reply exactly with `" + reply + "`.",
  ].join("\n");
  return { question, reply };
}

export function preparePlanningPublication(input: PlanningTransition, deps: PublicationDeps): Promise<Result<PreparedPlan>> {
  const request = structuredClone(input);
  return withProject(deps, async ({ deps, file, current, project }) => {
    const { cwd, original, revision, spec } = project.scope;
    const { head } = request;
    if (!isDeepStrictEqual(request, { cwd, legacyProjectDir: original, spec, revision, step: "invite-review", head })) return changed;
    const previous = readEntry(file);
    if (previous !== undefined && !/^prepared [a-f0-9]{64}$/.test(previous)) return interrupted;
    const read = await deps.readUserDecisions();
    if (!read.ok) return read;
    const evidence = structuredClone(read.value);
    if (!matchesPlanningStep(evidence, project.scope, "invite-review") || !current(head)) return changed;
    const proof = presentation(project.scope, evidence.decisions.at(-1)!);
    if (proof && (!isDeepStrictEqual(proof.project, project) || previous !== undefined)) return changed;
    const verified = await verifyPlanningTransition(request, { ...deps, async readUserDecisions() {
      const latest = await deps.readUserDecisions();
      return latest.ok && isDeepStrictEqual(evidence, latest.value) ? latest : changed;
    } });
    if (!verified.ok) return verified;
    if (!current(head)) return changed;
    const snapshot = planningSnapshot(project, deps.runner, head, proof?.publish);
    if (!snapshot.ok) return snapshot;
    const plan = { project, evidence, head, ...snapshot.value, nonce: crypto.randomUUID() };
    if (!current(head) || !changeIfUnchanged(file, previous, "prepared " + digest(plan))) return changed;
    return { ok: true, value: plan };
  });
}

export function publicationReceipts(plan: PreparedPlan, turn: string) {
  const receipts = decisionReceipts(plan.evidence);
  const last = receipts.at(-1)!;
  const proof = presentation(plan.project.scope, plan.evidence.decisions.at(-1)!);
  if (proof) {
    if (last.turn !== turn || proof.publish !== plan.publish || !isDeepStrictEqual(proof.project, plan.project)) throw Error("Changed delivery turn");
    return receipts;
  }
  return [...receipts, { questionTurn: last.turn, turn, ...publicationApproval(plan) }];
}

async function verifyApproval(plan: PreparedPlan, turn: string, deps: PublicationDeps, endpoint: string) {
  const rpc = await deps.connectAuthor(endpoint);
  if (!rpc.ok) return rpc;
  try {
    await checkReceipts(rpc.value, plan.evidence.scope, publicationReceipts(plan, turn));
    return { ok: true, value: true } as const;
  } catch { return changed; }
  finally { rpc.value.close(); }
}

function send(boundary: Boundary, plan: PreparedPlan, turn: string): Result<string> {
  const { deps: { runner }, project, file, current } = boundary;
  const { publish, head } = plan;
  const { defaultBranch, origin, main, scope } = project;
  const ref = "refs/heads/" + defaultBranch;
  const pending = publicationReceipt(plan, turn, "pending");
  if (!plan.author || publicationAuthor(gitAt(scope.cwd, runner), head, publish) !== plan.author
    || !current(head) || !changeIfUnchanged(file, "prepared " + digest(plan), pending)) return changed;
  try {
    const sent = gitAt(scope.cwd, runner).run(["push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no",
      "--force-with-lease=" + ref + ":" + main, origin, publish + ":" + ref], NETWORK);
    if (sent.code || pushOutcome(sent, ref, "refused").kind !== "pushed" || !atDestination(project, runner, publish)
      || !changeIfUnchanged(file, pending, publicationReceipt(plan, turn, "published"))) return interrupted;
    return { ok: true, value: publish };
  } catch { return interrupted; }
}

export function sendPlanningPublication(input: PreparedPlan, turn: string, deps: PublicationDeps): Promise<Result<string>> {
  const plan = structuredClone(input);
  return withProject(deps, async (boundary) => {
    const { project, file, deps } = boundary;
    const { cwd, original, revision, spec, author } = project.scope;
    if (!isDeepStrictEqual(plan.project, project) || !matchesPlanningStep(plan.evidence, project.scope, "invite-review")
      || readEntry(file) !== "prepared " + digest(plan)) return changed;
    const pickup = pickupFile(cwd, deps.runner);
    return serializePilotWrite(pickup, async () => {
      if (pendingPickup(pickup)) return changed;
      const first = await verifyCodexSession(cwd, author, deps, undefined, "caller");
      if (!first.ok || !first.value.endpoint) return changed;
      const approved = await verifyApproval(plan, turn, deps, first.value.endpoint);
      if (!approved.ok) return approved;
      const commit = checkPlanningCommit(plan.evidence, plan.head, deps.runner);
      if (!commit.ok) return commit;
      const latest = await verifyCodexSession(cwd, author, deps);
      if (!latest.ok || latest.value.endpoint !== first.value.endpoint) return changed;
      const latestApproval = await verifyApproval(plan, turn, deps, first.value.endpoint);
      if (!latestApproval.ok) return latestApproval;
      const active = latest.value.snapshot.sessions.filter((s) => sameSession(s.ref, author));
      const [root] = active;
      const workspace = verifyPilotWorkspace(cwd, original, deps.runner);
      if (!workspace.ok || workspace.value !== cwd || active.length !== 1 || !root || root.status !== "busy" || root.parent || root.attention
        || pickup !== pickupFile(cwd, deps.runner) || pendingPickup(pickup)) return changed;
      const request = { cwd, legacyProjectDir: original, revision, request: { mode: "create", name: spec } };
      const target = { kind: "local-pilot", mode: "create", spec } as const;
      return withPickup({ own: author, native: latest.value, request, target, argv: ["context", "create", spec] }, deps, async () => {
        const checked = checkPlanningCommit(plan.evidence, plan.head, deps.runner);
        return checked.ok ? send(boundary, plan, turn) : checked;
      }, async () => changed);
    });
  });
}
