import { claimOfRow } from "../claims/claim-row";
import { claimsOnTheirWay } from "../claims/on-this-computer";
import { originTip } from "../core/local-commits";
import { fetchClaims } from "../claims/remote";
import { headCommit, gitAt, gitCommonDir, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { isGateItem } from "../core/gate";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { defaultBranch } from "../sync/default-branch";
import { resolveSpec } from "../core/spec-folders";
import { phaseMerged, phaseShipped } from "../plan/delivery-history";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { type PrDoc } from "../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { ReleaseRequest } from "../plan/docs/release-doc";
import { taskCommit } from "../plan/docs/task-evidence";
import { readPlansNow, type PlanReadDeps, type PlanSource } from "../plan/read-plans";
import { phaseDocDone, type JoinedPlan } from "../plan/state-source";
import { specLayout, type SpecLayout } from "../pr/groups";
import { pinDefault } from "../publish/snapshot";
import { aboutOf } from "../questions/question-doc";
import { workersOf } from "./read-workers";
import { readCandidate, type Candidate } from "./read-branch-changes";
import { contains } from "./read-landed-work";
import { occupies } from "./rules/crews";
import { branchChanges, type LaneHistory } from "./rules/branch-changes";
import { releaseContents, type ReleaseContents, type ReleaseFacts, type ReleasePhase } from "./rules/release-contents";
import { unpublishedPlan } from "./worker-progress";

export interface ReleaseCheck {
  spec: string;
  branch: string;
  release?: ReleaseRequest;
  // Phases of this branch that are still open.
  open: string[];
  // The PR the board knows for this branch.
  number?: number;
  // The exact commits that were compared. Absent when one of them couldn't be read.
  pinned?: { base: string; head: string; planVersion: number };
  contents: ReleaseContents;
}

interface Source {
  git: Git;
  plan: JoinedPlan;
  layout: SpecLayout;
  phases: PhaseDoc[];
  docs: readonly PrDoc[];
}

// What a PR from the spec's shared branch would carry right now. It reads and fetches only.
// Undefined for a spec that ships without a shared branch. `sends`: this folder's HEAD is what the PR would be opened from.
export function checkRelease(projectDir: string, spec: string, deps: PlanReadDeps & { now: () => Date }, { sends = false } = {}): ReleaseCheck | undefined {
  return checkReleaseAt(projectDir, spec, deps, readPlansNow(projectDir, deps, deps.now()), sends);
}

export function checkReleaseAt(projectDir: string, spec: string, deps: PlanReadDeps, plans: PlanSource, sends = false): ReleaseCheck | undefined {
  const published = plans.published ?? plans;
  const folder = resolveSpec(projectDir, spec);
  const plan = published.joined(spec);
  if (!plan || typeof folder === "string") return undefined;
  const layout = specLayout(published.state(folder), plan.spec.specBranch);
  if (!layout.finalPr) return undefined;
  const lanes = new Set(layout.finalPr.phases.map(({ id }) => id));
  const phases = plan.phases.filter(({ id }) => lanes.has(id));
  const pr = published.prs(spec)?.find(({ group, branch }) => group === DEFAULT_PR_GROUP && branch === layout.finalPr?.head);
  const check = { spec, ...(plan.spec.release && { release: plan.spec.release }), branch: layout.finalPr.head, open: phases.filter((phase) => !phaseDocDone(phase)).map(({ id }) => id), ...(pr?.number && { number: pr.number }) };
  const git = gitAt(projectDir, deps.runner);
  const unshared = unpublishedPlan(plans, git, projectDir, spec);
  if (unshared) return { ...check, contents: { kind: "reconcile", reason: `${unshared}; it is sent by itself, then check again` } };
  const tips = pinTips(git, defaultBranch(projectDir, deps.runner), check.branch, spec);
  if (!tips.ok) return { ...check, contents: { kind: "reconcile", reason: tips.reason } };
  const here = sends ? headCommit(git) : undefined;
  if (here && (!here.ok || here.value !== tips.value.head)) return { ...check, contents: { kind: "reconcile", reason: `this folder is not at ${check.branch} on origin; push or update it first` } };
  const facts = readFacts({ git, plan, layout, phases, docs: published.prs(spec) ?? [] }, tips.value);
  const pinned = { ...tips.value, planVersion: plan.spec.planVersion };
  if (!facts.ok) return { ...check, pinned, contents: { kind: "reconcile", reason: facts.reason } };
  return { ...check, pinned, contents: releaseContents({ ...facts.value, ...(pr?.number && { known: { number: pr.number, state: pr.state } }) }) };
}

function pinTips(git: Git, main: string | undefined, branch: string, spec: string): Result<{ base: string; head: string }> {
  if (!main) return { ok: false, reason: "can't tell the default branch" };
  const base = pinDefault(git, main, NETWORK);
  if (!base.ok) return base;
  const head = pinDefault(git, branch, NETWORK);
  if (!head.ok) return head;
  const lanes = `refs/heads/feat/${spec}-pr-*`;
  const fetched = networkGit(git).out(["fetch", "-q", "--no-tags", "origin", `+${lanes}:${lanes.replace("heads", "remotes/origin")}`], NETWORK);
  return fetched.ok ? { ok: true, value: { base: base.value, head: head.value } } : { ok: false, reason: `can't read the lanes (${fetched.reason})` };
}

function readFacts(source: Source, { base, head }: { base: string; head: string }): Result<ReleaseFacts> {
  const { git, plan, phases, docs } = source;
  const cut = plan.spec.specBranch;
  if (!cut) return { ok: false, reason: "the spec has no shared branch" };
  if (contains(git, head, cut.cutFrom) !== true) return { ok: false, reason: `the branch no longer holds ${cut.cutFrom.slice(0, 7)}, the commit it was cut from` };
  const writers = readWriters(git, plan.spec.name, phases);
  if (!writers.ok) return writers;
  const merges = new Map(plan.phases.flatMap((phase) => phase.merges ?? []).map((merge) => [merge.head, merge.mergedSha]));
  const delivered = [...merges].filter(([sha, mergedSha]) => contains(git, base, mergedSha) === true && contains(git, sha, sha) === true).map(([sha]) => sha);
  // A branch that follows a squash starts at a commit of its own (`joinRelease`). It holds main and changes nothing.
  delivered.push(cut.cutFrom);
  const candidate = readCandidate(git, base, head, delivered);
  if (!candidate.ok) return candidate;
  const { commits, differs, unexplained, dropped } = candidate.value;
  const lanes = laneHistories(source, head, [`^${base}`, ...delivered.map((sha) => `^${sha}`)]);
  const recorded = phases.map((phase) => recordedWork(phase, commits.map(({ id }) => id), git));
  const ticks = recorded.flatMap(({ id, commits: made }) => made.map((commit) => ({ phase: id, commit })));
  const changes = branchChanges({ head, cutFrom: cut.cutFrom, commits, differs, pushes: cut.pushes ?? [], attributed: cut.attributed ?? [], ticks, lanes });
  const changed = new Set(changes.flatMap(({ owner }) => (typeof owner === "object" && "phase" in owner ? [owner.phase] : [])));
  const late = new Set(lanes.filter(({ phases: all, own }) => all.every(({ done }) => done) && own.length > 0).flatMap(({ phases: all }) => all.map(({ id }) => id)));
  return { ok: true, value: {
    phases: phases.map((phase, at) => releasePhase(phase, recorded[at]!, { plan, docs, git, head, candidate: candidate.value, changed, late })),
    changes, unexplained, dropped, attributed: new Set(cut.attributed?.map(({ commit }) => commit)), writers: writers.value } };
}

interface Recorded {
  id: string;
  tasks: string[];
  commits: string[];
  // Finished tasks that should have a commit and don't.
  bare: string[];
}

// Only work no earlier release carried.
function recordedWork(phase: PhaseDoc, candidate: readonly string[], git: Git): Recorded {
  const covered = new Set(phase.merges?.flatMap(({ tasks }) => tasks));
  const tasks = phase.tasks.filter((task) => task.done && !covered.has(task.id));
  const code = tasks.filter((task) => !task.gate && !isGateItem(task.text));
  const commits = code.flatMap((task) => taskCommit(task) ?? []).map((sha) => candidate.find((id) => id.startsWith(sha)) ?? fullSha(git, sha));
  return { id: phase.id, tasks: tasks.map(({ id }) => id), commits: [...new Set(commits)], bare: code.filter((task) => !taskCommit(task)).map(({ id }) => id) };
}

function fullSha(git: Git, sha: string): string {
  const full = git.out(["rev-parse", "--verify", "-q", `${sha}^{commit}`]);
  return full.ok ? full.value : sha;
}

interface PhaseWorld {
  plan: JoinedPlan;
  docs: readonly PrDoc[];
  git: Git;
  head: string;
  candidate: Candidate;
  changed: ReadonlySet<string>;
  late: ReadonlySet<string>;
}

function releasePhase(phase: PhaseDoc, work: Recorded, world: PhaseWorld): ReleasePhase {
  const about = world.plan.questions?.find((each) => !each.answer && aboutOf(each.about)?.phase === phase.id)?.question;
  const parked = phase.parks?.find((park) => !park.answer)?.question;
  const question = about ?? parked;
  const done = phaseDocDone(phase);
  const onBranch = done ? finishedOnBranch(phase.id, work, world) : world.changed.has(phase.id) ? "some" : "none";
  // An older merge left no proof on the phase. Its work isn't missing from the branch, it is on the default branch.
  const shipped = phaseMerged(phase) || phase.deployed !== undefined || (done && onBranch === "none" && phaseShipped(phase, world.docs));
  return { id: phase.id, tasks: work.tasks, commits: work.commits, done, shipped, onBranch, ...(question && { question }) };
}

function finishedOnBranch(id: string, { commits, bare }: Recorded, { git, head, candidate, late }: PhaseWorld): ReleasePhase["onBranch"] {
  if (bare.length > 0) return { unknown: `no commit is recorded for ${bare.join(", ")}` };
  if (commits.length === 0) return { unknown: "it recorded no commit" };
  const known = new Set(candidate.commits.map((commit) => commit.id));
  const held = commits.map((sha) => known.has(sha) || contains(git, head, sha));
  const missing = commits.find((_, at) => held[at] === "unknown");
  if (missing) return { unknown: `commit ${missing.slice(0, 7)} is not in this clone` };
  if (held.every((each) => each === false)) return "none";
  return held.includes(false) || late.has(id) ? "some" : "all";
}

// `own`: commits somebody made in the lane that the shared branch lacks.
function laneHistories({ git, layout, phases }: Source, head: string, without: readonly string[]): (LaneHistory & { own: string[] })[] {
  return [...layout.groups].filter(([, group]) => group.base.kind === "spec-branch").map(([lane, group]) => {
    const tip = originTip(git, group.branch);
    const list = (...flags: string[]) => {
      const listed = tip.ok ? git.out(["--no-replace-objects", "rev-list", "--first-parent", ...flags, tip.value, ...without]) : tip;
      return listed.ok ? listed.value.split("\n").filter(Boolean) : [];
    };
    const inLane = new Set(group.phases.map(({ id }) => id));
    return { lane, phases: phases.filter(({ id }) => inLane.has(id)).map((phase) => ({ id: phase.id, done: phaseDocDone(phase) })), line: new Set(list()), own: list("--no-merges", `^${head}`) };
  });
}

// Claims on any machine, plus workers of this one that were started and not closed yet.
function readWriters(git: Git, spec: string, phases: readonly PhaseDoc[]): Result<ReleaseFacts["writers"]> {
  const remote = fetchClaims(git);
  if (!remote.ok) return { ok: false, reason: `can't read who holds a phase (${remote.reason})` };
  const unsent = claimsOnTheirWay(git, spec);
  if (!unsent.ok) return unsent;
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  const workers = workersOf(common.value);
  if (!workers.ok) return workers;
  const claimed = [...remote.value.filter(({ claim }) => claim.spec === spec).map(({ claim }) => claim), ...unsent.value.map(claimOfRow)]
    .map(({ phase, sessionId }) => ({ phase, session: `session ${sessionId}` }));
  const started = workers.value.filter((worker) => occupies(worker) && worker.kind === "execute" && worker.spec === spec).map(({ target }) => ({ phase: target, session: "a worker started here" }));
  const lanes = new Set(phases.map(({ id }) => id));
  const writers = new Map([...started, ...claimed].filter(({ phase }) => lanes.has(phase)).map((writer) => [writer.phase, writer]));
  return { ok: true, value: [...writers.values()] };
}
