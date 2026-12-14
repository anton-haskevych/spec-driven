import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { reviewAttempt } from "../../publish/review-attempt";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { readProofFile } from "./launch-witness";
import { serializePilotWrite } from "./pickup-state";
import { withPlanningHost } from "./planning-host";
import { localRunner, publicationAuthor } from "./planning-publication-git";
import { findingsSnapshot, pushReview, reviewSnapshotMatches } from "./review-publication-git";
import { currentReview, observeReview, type DeliveryRequest, type Observed } from "./review-recipient";

const refused = { ok: false, reason: "Cannot verify review, publication decision or destination. Preserve the original evidence." } as const;
const uncertain = { ok: false, reason: "Findings delivery uncertain. Reconcile the original attempt without sending again." } as const;

function proposal(value: Observed, publishedAt: string) {
  const { p, plan, reviewedAt, artifact, proof, questionTurn, instance } = value;
  const { origin, defaultBranch } = plan.project;
  const destination = "refs/heads/" + defaultBranch;
  const binding = JSON.stringify([p, plan, proof, instance, reviewedAt, artifact, destination, publishedAt, questionTurn]);
  const digest = Bun.CryptoHasher.hash("sha256", binding, "hex");
  if (!value.legacy) return { destination, text: JSON.stringify({ publishedAt, digest }) };
  const reply = "Publish findings " + digest.slice(0, 16);
  const question = [
    "Publish only " + JSON.stringify(artifact.path) + " for " + p.spec + "?",
    "Author " + JSON.stringify(p.outgoing) + " · reviewer " + JSON.stringify(p.successor),
    "Plan " + p.head + " · findings " + reviewedAt,
    "Advance " + JSON.stringify(origin) + " " + destination + " from " + plan.publish + " to " + publishedAt + ".",
    "To confirm, reply exactly with `" + reply + "`.",
  ].join("\n");
  return { question, reply, destination, text: JSON.stringify({ publishedAt, digest }) };
}

function target(request: DeliveryRequest, value: Observed) {
  const { reviewedAt, artifact, plan, file, p } = value;
  const path = file + ".publish-" + reviewedAt;
  const git = gitAt(p.cwd, localRunner(request.host.runner));
  const saved = readProofFile(path);
  const previous = parseJson(saved ?? "");
  const prepare = request.stage === "deliver" && saved === undefined;
  const publishedAt = prepare ? findingsSnapshot(git, plan.publish, reviewedAt, "docs/specs/" + p.spec + "/" + artifact.path,
      artifact.edits?.map(edit => "docs/specs/" + p.spec + "/" + edit.path))
    : isRecord(previous) && previous.publishedAt;
  if (typeof publishedAt !== "string" || !fullCommit(publishedAt)
    || !reviewSnapshotMatches(git, { head: p.head, main: plan.publish }, reviewedAt, publishedAt)
    || publicationAuthor(git, reviewedAt, publishedAt) !== plan.author) return;
  const approval = proposal(value, publishedAt);
  const spent = value.legacy ? JSON.stringify({ publishedAt, attempted: approval.text })
    : JSON.stringify({ publishedAt, review: approval.text });
  if (!prepare && (request.stage !== "reconcile" || spent !== saved)) return;
  const attempt = reviewAttempt(value.common, reviewedAt, [approval.text, value.answer]);
  return { ...approval, spent, attempt, path, git, publishedAt, prepare };
}

async function deliver(request: DeliveryRequest, verify: () => boolean): Promise<Result<string>> {
  const value = await observeReview(request);
  const { stage } = request;
  const { answer, final, plan, reviewedAt, artifact, p } = value;
  const scope = target(request, value);
  if (!scope) return refused;
  const { question, reply, destination, attempt, path, git, publishedAt } = scope;
  const fresh = async (tip: string) => isDeepStrictEqual(value, await observeReview(request))
    && currentReview(request, value, tip) && verify();
  if (value.legacy && (final !== question || answer?.input !== reply)) return refused;
  if (stage === "reconcile") {
    if (!attempt.matches() || !await fresh(publishedAt) || !attempt.matches() || readProofFile(path) !== scope.spent) return uncertain;
    return { ok: true, value: JSON.stringify({ spec: p.spec, author: plan.project.scope.author, reviewer: { source: LOCAL_CODEX, id: p.successor },
      head: p.head, plan: plan.publish, reviewedAt, publishedAt, destination, artifact }) };
  }
  if (!scope.prepare || !attempt.absent() || !await fresh(plan.publish)
    || !createExclusive(path, scope.spent, crypto.randomUUID()) || !attempt.begin()) return refused;
  try {
    if (readProofFile(path) !== scope.spent || !attempt.matches() || !currentReview(request, value, plan.publish) || !verify()
      || !pushReview(git, plan.project.origin, destination, plan.publish, publishedAt)
      || !await fresh(publishedAt) || !attempt.matches() || readProofFile(path) !== scope.spent) return uncertain;
    return { ok: true, value: "Verified shared findings at " + publishedAt + "." };
  } catch { return uncertain; }
}

export async function requestReviewPublication(args: string[], input: Record<string, unknown>): Promise<Result<string>> {
  const { stage } = input;
  if (!isDeepStrictEqual(input, { action: "publish-review", stage })
    || (stage !== "deliver" && stage !== "reconcile")) return refused;
  const result = await withPlanningHost(args, scope => scope, async (scope, host, assets) => {
    const request: DeliveryRequest = { stage, args, scope, host, assets };
    if (stage === "reconcile") return deliver(request, () => true);
    const runner = localRunner(host.runner);
    const { file } = await observeReview(request);
    return withWorkspaceLease(scope.legacyProjectDir, runner, original =>
      withWorkspaceLease(scope.cwd, runner, pilot => serializePilotWrite(file, () =>
        deliver(request, () => original().ok && pilot().ok))));
  });
  return result ?? refused;
}
