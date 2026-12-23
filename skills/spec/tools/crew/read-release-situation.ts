import { prClaimGroup } from "../claims/pr-claim";
import { fetchClaims } from "../claims/remote";
import { readClaimDocuments } from "../claims/read-documents";
import { gitAt, gitCommonDir, stateDirIn, type Git } from "../core/git";
import { isRecord } from "../core/frontmatter";
import type { Result } from "../core/result";
import { defaultBranch } from "../core/run";
import { DEFAULT_PR_GROUP, deliveryBranch, type PrDoc } from "../plan/docs/pr-doc";
import type { ReleaseRequest, SealedRelease } from "../plan/docs/release-doc";
import { gitMergeEvidence } from "../plan/merge-proof";
import { prObservedOf, prObservedOfRow } from "../plan/pr-observed";
import { isFiledClosedPr, type PrObserved } from "../plan/pr-sync";
import { readRelease } from "../plan/release-request";
import type { JoinedPlan } from "../plan/state-source";
import { HOLD_LABEL } from "../pr/checks/rollup";
import { ghClient, prLookup } from "../pr/gh";
import { observePrs, type PrReading } from "../pr/observe";
import { listOutbox, outboxDir } from "../record/outbox";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { CrewDeps } from "./deps";
import { readRecords } from "./held-work";
import { checkRelease } from "./read-release-contents";
import { reservationOf } from "./reservations-document";
import { newChangesRequest } from "./review-launches";
import { leadsTo, type PrSeen, type ReleaseSituation } from "./rules/release-step";

export interface ReleaseNow {
  plan: JoinedPlan;
  situation: ReleaseSituation;
  // What was compared, for the seal.
  pinned?: { base: string; head: string; planVersion: number };
  // The PR as GitHub has it, for the board.
  observed?: PrObserved;
}

export interface ReleaseLook {
  // The run file, which remembers the reviews a worker was started for.
  runText: string;
  stuck: ReadonlyMap<string, string>;
}

// Everything the next step depends on, read fresh. Undefined: nobody asked for a release.
export async function readReleaseSituation(projectDir: string, spec: string, deps: CrewDeps, { runText, stuck }: ReleaseLook): Promise<Result<ReleaseNow | undefined>> {
  const git = gitAt(projectDir, deps.runner);
  const { release, plan, docs } = readRelease(projectDir, git, {}, spec);
  if (release === "unread") return { ok: false, reason: "origin didn't answer" };
  if (!release || !plan) return { ok: true, value: undefined };
  const sitter = finalPrWorker(git, spec);
  if (!sitter.ok) return sitter;
  const moves = { pushes: plan.spec.specBranch?.pushes ?? [], attributed: plan.spec.specBranch?.attributed ?? [] };
  const { seen, observed } = await readPr({ projectDir, git, deps, plan, docs, release, moves, runText });
  const check = seen.kind === "none" ? checkRelease(projectDir, spec, deps) : undefined;
  return { ok: true, value: {
    plan, ...(observed && { observed }), ...(check?.pinned && { pinned: check.pinned }),
    situation: { release, pr: seen, ...moves, unsent: unsentPush(git, spec), sitter: sitter.value, stuck, ...(check?.pinned && { tip: check.pinned.head }), ...(check && { contents: check.contents }) },
  } };
}

// Somebody holds the final PR's claim on any machine, or a worker started for it here hasn't been closed.
export function finalPrWorker(git: Git, spec: string): Result<boolean> {
  const isFinal = (group: string | undefined) => group?.toLowerCase() === DEFAULT_PR_GROUP;
  const claims = fetchClaims(git);
  if (!claims.ok) return { ok: false, reason: `can't read who works on the PR (${claims.reason})` };
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  const local = readClaimDocuments(stateDirIn(common.value, "claims"), CLAUDE_CODE_SOURCE);
  if (!local.ok) return { ok: false, reason: `can't read the claims on this machine (${local.reason})` };
  const records = readRecords(common.value);
  if (typeof records === "string") return { ok: false, reason: records };
  return { ok: true, value: [...claims.value, ...local.value].some(({ claim }) => claim.spec === spec && isFinal(prClaimGroup(claim.phase)))
    || records.workers.map((row) => reservationOf(row).target).some((target) => target.kind === "babysit" && target.spec === spec && isFinal(target.id)) };
}

export function unsentPush(git: Git, spec: string): boolean {
  const common = gitCommonDir(git);
  return common.ok && listOutbox(outboxDir(common.value)).some(({ command, args }) => command === "pushed" && isRecord(args) && args.spec === spec);
}

interface PrQuestion {
  projectDir: string;
  git: Git;
  deps: CrewDeps;
  plan: JoinedPlan;
  docs: readonly PrDoc[];
  release: ReleaseRequest;
  moves: Pick<ReleaseSituation, "pushes" | "attributed">;
  runText: string;
}

type PrAnswer = { seen: PrSeen; observed?: PrObserved };

async function readPr(question: PrQuestion): Promise<PrAnswer> {
  const { projectDir, deps, release } = question;
  if (release.pr === undefined) return findPr(question);
  const reading = (await observePrs(deps.asyncRunner, projectDir, [release.pr])).get(release.pr);
  if (reading?.kind === "read") return { seen: seenOf(question, reading.pr), observed: prObservedOfRow(reading.pr) };
  return { seen: reading?.kind === "missing" ? { kind: "none" } : { kind: "unknown", reason: reading?.reason ?? "no answer" } };
}

// Without a number, by the branch. An ended PR counts only when it holds what was sealed: the branch can have carried
// an earlier one.
function findPr({ projectDir, git, deps, plan, docs, release: { sealed }, moves }: PrQuestion): PrAnswer {
  const { name, specBranch } = plan.spec;
  const branch = sealed?.branch ?? (specBranch && deliveryBranch(name, specBranch));
  if (!branch) return { seen: { kind: "none" } };
  const found = prLookup(ghClient(projectDir, deps.runner), branch);
  if (found.kind === "failed") return { seen: { kind: "unknown", reason: found.reason } };
  if (found.kind === "none" || found.view.fork || isFiledClosedPr(docs, found.view)) return { seen: { kind: "none" } };
  const { number, headRefOid: head, state } = found.view;
  if (state !== "OPEN" && !(sealed && leadsTo(sealed, moves, head))) return { seen: { kind: "none" } };
  return { observed: prObservedOf(found.view), seen: { kind: "read", number, head, held: false, state: stateOf(state), ...(state === "MERGED" && sealed && { holdsSeal: holdsSeal(projectDir, git, deps, sealed, { number, head }) }) } };
}

function seenOf({ projectDir, git, deps, release: { sealed }, runText }: PrQuestion, row: PrReading): PrSeen {
  const { number, headRefOid: head } = row;
  if (!head) return { kind: "unknown", reason: `no commit for PR #${number}` };
  const changes = row.state === "OPEN" && row.review === "changes-requested" ? newChangesRequest(projectDir, deps.runner, { number, head }, runText) : undefined;
  return {
    kind: "read", number, head, state: stateOf(row.state), held: !!row.labels?.includes(HOLD_LABEL),
    ...(changes !== undefined && { review: { kind: "changes" as const, id: changes } }),
    ...(row.review === "approved" && { review: { kind: "approved" as const } }),
    ...(row.state === "MERGED" && sealed && { holdsSeal: holdsSeal(projectDir, git, deps, sealed, { number, head }) }),
  };
}

function holdsSeal(projectDir: string, git: Git, deps: CrewDeps, { head: checked }: SealedRelease, pr: { number: number; head: string }): boolean | "unknown" {
  const main = defaultBranch(projectDir, deps.runner);
  const held = main ? gitMergeEvidence(git, main).inHead(checked, pr) : "unknown";
  return held === "unknown" ? held : held === "yes";
}

const stateOf = (state: string) => (state === "MERGED" ? "merged" : state === "OPEN" ? "open" : "closed");
