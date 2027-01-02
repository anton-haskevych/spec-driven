import { relative } from "node:path";
import { activeBranch, headCommit, gitAt, type Git } from "../../core/git";
import { resolveSpec } from "../../core/spec-folders";
import type { Runner } from "../../core/run";
import { defaultBranch } from "../../sync/default-branch";
import type { Result } from "../../core/result";
import { pushBranch, pushResult, type PushGate } from "../../publish/push";
import { writeRefusal } from "../../runtime/write-guard";
import { babysitLogger, type BabysitLogger } from "../babysit/log";
import type { PollClock } from "../babysit/poll";
import type { PrView } from "../checks/types";
import { ghClient, prLookup } from "../gh";
import { groupBranch, phasesOnBranch, pickGroup, specLayout, type PrGroup } from "../groups";
import { isFinalPrGroup } from "../../plan/docs/default-pr-group";
import { laneHeadRefusal } from "./lane-head";
import { ghWrites } from "./gh-writes";
import { nextPrProblem, sinceMerged } from "./next-pr";
import { prBody, prTitle, type LeftByMerge } from "./pr-text";
import { markReadySafely, type ReadyOutcome } from "./ready-race";
import type { SpecPlans } from "../../plan/read-plans";
import type { Env } from "../../core/env";
import { prObservedOf } from "../../plan/pr-observed";
import { isArchivedPr, isFiledClosedPr, type PrObserved } from "../../plan/pr-sync";
import type { DeliveredPhase } from "../../plan/docs/delivery-doc";
import { deliveryOf, phasesToShip, uncoveredTasks } from "../../plan/delivery-history";
import { gitMergeEvidence } from "../../plan/merge-evidence";
import type { JoinedPlan } from "../../plan/state-source";
import { recordPr, type PrSyncDeps } from "../../plan/pr-sync-send";

export interface OpenRequest {
  spec: string;
  group?: string;
  draft: boolean;
}

export interface OpenDeps {
  runner: Runner;
  clock: PollClock;
  now: () => Date;
  env?: Env;
  gate: PushGate;
  plans(): SpecPlans;
  // What keeps the final PR of a spec with open phases from being opened. Asked only for such a PR.
  unfinished?: (spec: string) => string[] | undefined;
  // A release somebody asked for. Undefined: nobody did, and the final PR waits for every phase.
  release?: (spec: string) => SealedOpening | { refused: string } | undefined;
}

// What was checked and sealed is what the PR carries. Nothing is pushed: the commit is on origin already.
export interface SealedOpening {
  phases: readonly DeliveredPhase[];
  accepts(head: string): boolean;
  // The last look before a PR is created. Refused: nothing may be created. Otherwise what its description tells.
  lastLook(): Promise<{ refused: string } | { left: readonly LeftByMerge[] }>;
  // Keeps the number with the release. A reason: it isn't kept yet.
  opened(number: number): Promise<string | undefined>;
}

const SHORT_SHA = 7;

export async function openPr(projectDir: string, request: OpenRequest, deps: OpenDeps): Promise<string> {
  const spec = resolveSpec(projectDir, request.spec);
  if (typeof spec === "string") return `pr open: ${spec}`;
  const plans = deps.plans();
  let joined = plans.joined(spec.name);
  let prs = plans.specPrs(spec.name);
  const state = plans.state(spec);
  const layout = specLayout(state, joined?.spec.specBranch);
  const group = pickGroup(state, request.group, layout);
  if (!group.ok) return `pr open: ${group.reason}`;

  const release = isFinalPrGroup(layout, group.value.name) ? deps.release?.(spec.name) : undefined;
  if (release && "refused" in release) return `pr open: ${release.refused}`;
  const branch = groupBranch(layout, group.value);
  const laneHead = laneHeadRefusal(layout, branch);
  if (laneHead) return laneHead;
  const git = gitAt(projectDir, deps.runner);
  const log = babysitLogger(git, deps.now);
  const seen = prLookup(ghClient(projectDir, deps.runner), branch);
  const existing = seen.kind === "found" && isFiledClosedPr(prs?.docs, seen.view) ? { kind: "none" as const } : seen;
  if (existing.kind === "failed") return "pr open: " + existing.reason;
  const shipping = phasesOnBranch(layout, branch);
  const ended = existing.kind === "found" && existing.view.state !== "OPEN" ? existing.view : undefined;
  if (ended) {
    const notes: string[] = [];
    if (joined && ended.state === "MERGED") {
      notes.push(...await recordPr(projectDir, joined, prObservedOf(ended), "pr open", recordDeps(deps)));
      const now = deps.plans();
      [joined, prs] = [now.joined(spec.name), now.specPrs(spec.name)];
    }
    const problem = nextPrProblem(git, ended, { spec: spec.name, branch, isShared: isFinalPrGroup(layout, group.value.name), phases: shipping, plan: joined, prs });
    if (problem) return [...notes, `pr open: ${problem}`].join("\n");
  }
  const prior = prs?.docs.find(p => p.branch === branch && p.number && !isArchivedPr(p));
  if (prior && (existing.kind !== "found" || prior.number !== existing.view.number))
    return "pr open: reconcile recorded PR #" + prior.number + " before opening";
  const opens = existing.kind !== "found" || !!ended || (existing.view.isDraft && !request.draft);
  const unfinished = opens && !release && isFinalPrGroup(layout, group.value.name) && group.value.phases.some((phase) => !phase.done) ? deps.unfinished?.(spec.name) : undefined;
  if (unfinished) return ["pr open: nothing pushed or opened.", ...unfinished].join("\n");
  const ships = new Set(shipping.map((phase) => phase.id));
  const plan = joined;
  // The phases finished when this PR was submitted, kept with it: work ticked later was not in it.
  const recorded = async (line: string, seen: PrObserved) => {
    if (!plan) return line;
    const unkept = await release?.opened(seen.number);
    if (unkept) line = `pr open: PR #${seen.number} is not kept with the release yet: ${unkept}. The next crew tick finds it by its branch\n${line}`;
    const base = defaultBranch(projectDir, deps.runner);
    const delivery = !base || !seen.headRefOid ? undefined : release ? { number: seen.number, base, head: seen.headRefOid, phases: [...release.phases] } : deliveryOf(plan.phases.filter((phase) => ships.has(phase.id)), { number: seen.number, base, head: seen.headRefOid }, gitMergeEvidence(git, base));
    return [...(await recordPr(projectDir, plan, seen, "pr open", recordDeps(deps), delivery)), line].join("\n");
  };
  if (existing.kind === "found" && existing.view.state === "OPEN") {
    const { headRefOid: head, number } = existing.view;
    if (release && !release.accepts(head)) return `pr open: PR #${number} is at ${head.slice(0, SHORT_SHA)}, which is not what the release checked. The overseer's next crew tick says what to do`;
    return reportOrMarkReady(existing.view, request.draft, projectDir, release ? { ...deps, gate: () => undefined } : deps, log, recorded);
  }

  const inRelease = group.value.phases.filter((phase) => !release || release.phases.some(({ id }) => id === phase.id));
  const opened = await createPr(projectDir, git, branch, { path: relative(projectDir, spec.dir), name: spec.name, group: { ...group.value, phases: phasesToShip(inRelease, plan, prs, ended && sinceMerged(git, ended)) }, newTasks: newTasks(plan) }, request.draft, deps, release);
  if (!opened.ok) return `pr open: ${opened.reason}`;
  const { number, url, head } = opened.value;
  const sha = head.slice(0, SHORT_SHA);
  const kind = request.draft ? "draft" : "ready";
  log(number, { event: "opened", sha, detail: `${kind} · head ${sha}` });
  const line = `PR: #${number} ${request.draft ? "opened as a draft" : "opened ready"} · ${url}`;
  return recorded(line, { number, branch, state: request.draft ? "draft" : "open", ...(head ? { headRefOid: head } : {}) });
}

type Recorded = (line: string, seen: PrObserved) => Promise<string>;

function publicationRefusal(projectDir: string, runner: Runner): string | undefined {
  const reason = writeRefusal(projectDir, runner);
  return reason && `writer protection: ${reason}`;
}

async function reportOrMarkReady(view: PrView, keepDraft: boolean, projectDir: string, deps: OpenDeps, log: BabysitLogger, recorded: Recorded): Promise<string> {
  if (!view.isDraft) return recorded(`PR: #${view.number} already open · ${view.url}`, prObservedOf(view));
  if (keepDraft) return recorded(`PR: #${view.number} already open as a draft · ${view.url}`, prObservedOf(view));
  const hold = deps.gate(view.headRefName, undefined);
  if (hold) return `pr open: ${hold.reason}`;
  const reads = ghClient(projectDir, deps.runner);
  const writes = ghWrites(projectDir, deps.runner);
  const ready = (pr: number): Result<void> => {
    const reason = publicationRefusal(projectDir, deps.runner);
    return reason ? { ok: false, reason } : writes.ready(pr);
  };
  const outcome = await markReadySafely(view.number, view.headRefOid, { reads, writes: { ready }, clock: deps.clock });
  if (!outcome.ok) return `pr open: ${outcome.reason}`;
  const sha = view.headRefOid.slice(0, SHORT_SHA);
  const detail = readyDetail(outcome.value, sha);
  log(view.number, { event: "ready", sha, detail });
  return recorded(`PR: #${view.number} marked ready · ${detail}`, { ...prObservedOf(view, false), state: "open" });
}

function recordDeps(deps: OpenDeps): PrSyncDeps {
  return { runner: deps.runner, env: deps.env ?? {}, now: deps.now };
}

function readyDetail(outcome: ReadyOutcome, sha: string): string {
  switch (outcome.kind) {
    case "started":
      return `CI started (run ${outcome.runId})`;
    case "skipped":
      return `CI skipped on ${sha} — push a new commit`;
    case "no-run":
      return `no CI run on ${sha} after ${outcome.waitedMs / 1000}s`;
  }
}

interface SpecForPr {
  path: string;
  name: string;
  group: PrGroup;
  newTasks: ReadonlyMap<string, string[]>;
}

// Of a phase an earlier PR carried, only what came later is news.
function newTasks(plan: JoinedPlan | undefined): Map<string, string[]> {
  return new Map(plan?.phases.flatMap((phase) => (phase.merges?.length ? [[phase.id, uncoveredTasks(phase).map(({ text }) => text)] as const] : [])));
}

async function createPr(projectDir: string, git: Git, branch: string, spec: SpecForPr, draft: boolean, { runner, gate }: OpenDeps, release?: SealedOpening): Promise<Result<{ number: number; url: string; head: string }>> {
  const current = activeBranch(git);
  if (current.ok && current.value !== branch) return { ok: false, reason: `this tree is on ${current.value}, not ${branch} — run it in that branch's tree` };
  const base = defaultBranch(projectDir, runner);
  if (!base) return { ok: false, reason: "no default branch (origin/HEAD unset and gh did not answer)" };
  const beforePush = () => publicationRefusal(projectDir, runner);
  if (!release) {
    const pushed = pushResult(pushBranch(git, { defaultBranch: base }, { gate, beforePush }));
    if (!pushed.ok) return { ok: false, reason: `push failed — ${pushed.reason}` };
  }
  const head = headCommit(git);
  const refusal = publicationRefusal(projectDir, runner);
  if (refusal) return { ok: false, reason: `branch pushed, PR creation stopped — ${refusal}` };
  const look = await release?.lastLook();
  if (look && "refused" in look) return { ok: false, reason: `nothing opened — ${look.refused}` };
  const created = ghWrites(projectDir, runner).create({ base, head: branch, title: prTitle(spec.name, spec.group), body: prBody(spec.path, spec.group, spec.newTasks, look?.left), draft });
  return created.ok ? { ok: true, value: { ...created.value, head: head.ok ? head.value : "" } } : created;
}
