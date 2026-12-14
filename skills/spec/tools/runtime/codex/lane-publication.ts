import { relative } from "node:path";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import type { Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { resolveSpec } from "../../core/spec-folders";
import type { LaneReview, PreparedLane } from "../../publish/managed-lane";
import type { CheckedLane, LaneDecision } from "../../publish/managed-lane-attempt";
import { answer as prepareAnswer, hash, localDecision, type LaneWriter } from "./lane-request";
import { readEntry } from "./managed-entry-intent";
import { markerAt } from "./pre-send-recovery";

const answer = "Yes, publish the prepared lane";

export function validReview(row: unknown): row is LaneReview {
  const sha = (value: unknown) => typeof value === "string" && fullCommit(value);
  const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === "string");
  return isRecord(row) && typeof row.branch === "string" && typeof row.specBranch === "string"
    && sha(row.head) && sha(row.candidate) && sha(row.tree) && strings(row.changes) && strings(row.gates)
    && isRecord(row.tips) && sha(row.tips.main) && sha(row.tips.spec) && (row.tips.lane === null || sha(row.tips.lane));
}

export async function preparation(writer: LaneWriter, anchor: string) {
  const { bound: { active, git }, request } = writer;
  const file = writer.fileFor(request.head);
  const text = readEntry(file);
  const saved = parseJson(text ?? "");
  const identity = markerAt(file, 1048576n);
  if (!identity || !isRecord(saved) || typeof saved.date !== "string" || !validReview(saved.review)
    || typeof saved.reply !== "string" || saved.review.candidate !== request.head) return;
  const { review, date, reply } = saved;
  const tree = git.out(["--no-replace-objects", "rev-parse", "--verify", request.head + "^{tree}"]);
  if (!tree.ok || tree.value !== review.tree) return;
  const prior = await active.priorApproval(anchor, prepareAnswer, true);
  if (!prior?.messages?.question || !prior.messages.answer || prior.replyId !== reply || !prior.binding
    || prior.executionPath !== active.executionPath || prior.requestHash !== hash("merge-back " + request.spec)
    || new Set([anchor, prior.turnId, reply, active.originalTurn]).size !== 4
    || prior.questionHash !== hash(localDecision(writer, review, date, prior).question)) return;
  const unchanged = () => hash(markerAt(file, 1048576n) ?? null) === hash(identity) && readEntry(file) === text;
  const current = async () => unchanged() && hash(await active.priorApproval(anchor, prepareAnswer, true) ?? null) === hash(prior);
  const prepared: PreparedLane = { request: { ...request, mergeDate: date }, tips: review.tips, gates: review.gates };
  return { review, prepared, reply, current, unchanged, pin: hash([writer.scope, prepared, prior, text]) };
}

type Preparation = NonNullable<Awaited<ReturnType<typeof preparation>>>;

function changes(git: Git, before: string, head: string, path?: string) {
  const result = git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--no-ext-diff", "--no-renames",
    "--name-only", "-z", before, head, "--", ...(path ? [path] : [])]);
  if (!result.code && !result.stderr) return result.stdout.split("\0").filter(Boolean);
}

function publicationQuestion(writer: LaneWriter, local: Preparation, checked: CheckedLane, digest: string) {
  const { bound: { cwd, git, holder }, request: { spec, phase, head, defaultBranch } } = writer;
  const { review: { tips, branch, specBranch } } = local;
  const paths = changes(git, tips.spec, head);
  const folder = resolveSpec(cwd, spec);
  if (!paths || typeof folder === "string" || checked.tree !== local.review.tree) return;
  const docs = checked.to.main !== tips.main ? changes(git, tips.main, checked.to.main, relative(cwd, folder.dir)) : [];
  if (!docs) return;
  return [
    "Publish " + spec + " phase " + phase + " from " + JSON.stringify(cwd) + " at " + head + "?",
    "Writer " + JSON.stringify(holder.user) + ". Tested tree " + checked.tree + ". Keep the claim.",
    "Lane " + JSON.stringify(branch) + " from " + (tips.lane ?? "absent") + " to " + head + ".",
    "Spec branch " + JSON.stringify(specBranch) + " from " + tips.spec + " to " + head + ".",
    "Changes against the spec branch " + JSON.stringify(paths),
    "Default branch " + JSON.stringify(defaultBranch) + " at " + tips.main
      + (docs.length ? " receives " + checked.to.main + " with scoped docs " + JSON.stringify(docs) : " stays unchanged."),
    "Verified checks for this commit " + JSON.stringify(checked.results),
    "Reply exactly “" + answer + "” to approve one atomic attempt.",
    "Lane publication review " + digest,
  ].join("\n");
}

// Historical lane receipts retain the original question bytes for readback only.
export function publicationDecision(writer: LaneWriter, local: Preparation): LaneDecision {
  const { bound: { active }, verified } = writer;
  return {
    async authorize() { return; },
    async approved(checked, approval) {
      const prior = await active.priorApproval(local.reply, answer, true);
      if (!prior?.messages?.question || !prior.messages.answer || !prior.binding || prior.replyId !== approval
        || prior.executionPath !== active.executionPath || prior.requestHash !== hash("publish-lane " + writer.request.spec)
        || new Set([local.reply, prior.turnId, prior.replyId, active.originalTurn]).size !== 4) return false;
      const digest = hash([local.pin, checked, prior.binding, prior.turnId]);
      const question = publicationQuestion(writer, local, checked, digest);
      return !!question && prior.questionHash === hash(question) && await local.current() && await verified();
    },
  };
}
