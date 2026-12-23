import { remoteHeldClaims, type RemoteHeld } from "../claims/held";
import { remoteHolderName } from "../claims/holder";
import type { HeldPhases } from "../claims/live";
import type { HeldClaim } from "../claims/rules";
import { claimsDir, loadClaims } from "../claims/store";
import { authorName, gitAt, type Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { NETWORK } from "../core/remote-push";
import { rowKey } from "../core/row-key";
import type { Runner } from "../core/run";
import type { ReadSpecFile } from "../core/spec-docs";
import type { PhaseState, SpecState } from "../core/spec-state";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import type { PlanSource } from "../plan/read-plans";
import { branchOf, specLayout } from "../pr/groups";
import { pinDefault, type Pin } from "../publish/snapshot";
import { recordViewOf } from "../record/read";
import { readSessions } from "../sessions/list";
import { sameHost } from "../sessions/session-doc";
import { outsideWrites } from "../workspaces/admission";
import { branchDocuments, type BranchDocuments } from "./branch-documents";
import { lastWorkLine, type LastWork } from "./last-work";
import type { SpecFolder } from "../core/spec-folders";

// What a pack asks origin. A route that must stay offline has none.
export interface OriginReads {
  claims(projectDir: string): Promise<RemoteHeld>;
  branch(projectDir: string, branch: string): Promise<Pin>;
}

export function systemOriginReads(runner: Runner): OriginReads {
  return {
    claims: (projectDir) => outsideWrites(async () => {
      const git = gitAt(projectDir, runner);
      const dir = claimsDir(git);
      return dir.ok ? remoteHeldClaims(git, loadClaims(dir.value).claims.map((claim) => ({ claim }))) : dir;
    }),
    branch: (projectDir, branch) => outsideWrites(async () => pinDefault(gitAt(projectDir, runner), branch, NETWORK)),
  };
}

interface ClaimsElsewhere {
  claims: readonly HeldClaim[];
  // False when nobody could look. `problem` then says why.
  checked: boolean;
  problem?: string;
}

async function claimsElsewhere(projectDir: string, origin: OriginReads | undefined): Promise<ClaimsElsewhere> {
  if (!origin) return { claims: [], checked: false };
  const read = await origin.claims(projectDir);
  const problem = read.ok ? read.unchecked : read.reason;
  if (problem !== undefined) return { claims: [], checked: false, problem: `Claims of other machines were not checked: ${problem}.` };
  return { claims: read.ok ? read.value : [], checked: true };
}

export interface Before {
  projectDir: string;
  runner: Runner;
  plans: PlanSource;
  state: SpecState<SpecFolder>;
  // What other sessions of this machine hold.
  held: HeldPhases;
  ownSession?: string;
  now: Date;
}

// What opens a pack for somebody who continues a spec: who worked on it last, and the documents to show.
export interface PickedUp {
  lines: string[];
  state: SpecState<SpecFolder>;
  held: HeldPhases;
  // Open phases that another machine holds.
  elsewhere: PhaseState[];
  read?: ReadSpecFile;
}

type Facts = Before & { claims: ClaimsElsewhere };

// `choose` names the phase the pack is about. It is asked again once the newer documents are read.
export async function pickUp(before: Before, choose: (state: SpecState<SpecFolder>, held: HeldPhases) => PhaseState | undefined, origin?: OriginReads): Promise<PickedUp> {
  const claims = await claimsElsewhere(before.projectDir, origin);
  // Origin decides: its holder replaces a stale local one.
  const held = new Map([...before.held, ...claims.claims.flatMap(({ claim, holder }) => holder ? [[rowKey(claim), remoteHolderName({ claim, holder })] as const] : [])]);
  const facts: Facts = { ...before, held, claims };
  const elsewhereIn = (state: SpecState<SpecFolder>) => state.phases.filter((phase) => !phase.done && claimOn(claims, state.spec.name, phase.id));
  const target = choose(before.state, held) ?? elsewhereIn(before.state)[0];
  const documents = target && origin && await documentsOf(target, facts, origin);
  const state = documents?.read ? before.plans.state(before.state.spec, documents.read) : before.state;
  const elsewhere = elsewhereIn(state);
  const about = new Set([choose(state, held), ...elsewhere].filter((phase) => phase !== undefined));
  const work = [...about].map((phase) => lastWorkOn(phase, { ...facts, state }, documents?.tip));
  const lines = [...work, claims.problem, documents?.note].filter((line) => line !== undefined);
  return { lines, state, held, elsewhere, ...(documents?.read && { read: documents.read }) };
}

// The documents of the branch this phase was worked on: where its holder is, else its PR group's.
async function documentsOf(phase: PhaseState, { projectDir, runner, plans, state, claims }: Facts, origin: OriginReads): Promise<BranchDocuments | undefined> {
  const { name, dir } = state.spec;
  const claimed = claimOn(claims, name, phase.id)?.claim.branch;
  if (!claimed && !phase.code) return undefined;
  const layout = specLayout(state, plans.joined(name)?.spec.specBranch);
  const branch = claimed ?? branchOf(layout, phase.edges.pr ?? DEFAULT_PR_GROUP);
  // After a squash merge the old branch would bring back what main removed since.
  if (plans.prs(name)?.some((pr) => pr.branch === branch && pr.state === "merged")) return undefined;
  return branchDocuments(dir, branch, await origin.branch(projectDir, branch), runner);
}

function claimOn({ claims }: ClaimsElsewhere, spec: string, phase: string): HeldClaim | undefined {
  return claims.find(({ claim }) => claim.spec === spec && claim.phase === phase);
}

function lastWorkOn(phase: PhaseState, from: Facts, tip?: string): string | undefined {
  const { projectDir, runner, plans, state, claims, held, ownSession, now } = from;
  const spec = state.spec.name;
  if (phase.done) return undefined;
  const git = gitAt(projectDir, runner);
  const doc = plans.joined(spec)?.phases.find(({ id }) => id === phase.id);
  const remote = claimOn(claims, spec, phase.id);
  const worker = remote ? { session: remote.claim.sessionId, host: remote.holder?.host } : doc && lastWorker(doc);
  if (worker && worker.session === ownSession) return undefined;
  const sign = doc ? recordSign(git, plans, spec, phase.id) : noteSign(gitAt(state.spec.dir, runner), phase.id, tip);
  const session = worker && sessionOf(plans, worker);
  const label = held.get(rowKey({ spec, phase: phase.id }));
  const holder = remote?.holder ? { who: remote.holder.user, host: remote.holder.host } : label === undefined ? undefined : { who: label };
  const counts = phase.summary?.deliverables;
  const facts: LastWork = {
    phase: phase.id,
    ...(counts && { tasks: { done: counts.checked, total: counts.checked + counts.unchecked } }),
    ...(phase.summary?.nextRun[0] && { next: phase.summary.nextRun[0].replace(/\.$/, "") }),
    ...(session && { left: session }),
    claimsRead: claims.checked,
    me: authorName(git),
    now,
  };
  if (!remote?.holder) return lastWorkLine({ ...facts, ...(sign && { sign }), ...(holder && { holder }) });
  // Only the holder's own signs say whether the holder is still there.
  const signs = [remote.claim.claimedAt, session?.lastWriteAt, sign?.who === remote.holder.user ? sign.at : undefined];
  const at = signs.filter((time) => time !== undefined && Number.isFinite(Date.parse(time))).toSorted((a, b) => Date.parse(b ?? "") - Date.parse(a ?? ""))[0];
  return lastWorkLine({ ...facts, holder, ...(at && { sign: { who: remote.holder.user, at } }) });
}

interface Worker {
  session: string;
  host?: string;
}

// The session of the newest tick or note on this phase.
function lastWorker({ handoff, tasks }: PhaseDoc): Worker | undefined {
  const stamps = [
    ...(handoff ? [{ at: handoff.at, session: handoff.by, host: handoff.actor?.host }] : []),
    ...tasks.flatMap(({ doneAt, doneBy, doneBySession }) => doneAt && doneBy ? [{ at: doneAt, session: doneBy, host: doneBySession?.host }] : []),
  ];
  return stamps.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
}

function sessionOf({ record }: PlanSource, { session, host }: Worker) {
  const view = recordViewOf(record);
  return view && readSessions(view).find((doc) => doc.ref.id === session && (host === undefined || sameHost(doc.host, host)));
}

// Sessions are deleted at hand-off, so the person comes from the record's own commits. A plan edit is no work on the phase.
const WORK = /^record: (?:tick|note) /;
const WORK_WALK = "50";

function recordSign(git: Git, { record }: PlanSource, spec: string, phase: string): LastWork["sign"] {
  const tip = recordViewOf(record)?.tip;
  if (tip?.kind !== "at") return undefined;
  const log = git.out(["log", `--max-count=${WORK_WALK}`, "--format=%an%x00%aI%x00%s", tip.sha, "--", phaseDocPath(spec, phase)]);
  return log.ok ? signOf(log.value.split("\n").find((line) => WORK.test(line.split("\0")[2] ?? ""))) : undefined;
}

function noteSign(git: Git, phase: string, tip = "HEAD"): LastWork["sign"] {
  const log = git.out(["log", "--max-count=1", "--format=%an%x00%aI", "HEAD", tip, "--", phaseInFlightFile(phase)]);
  return log.ok ? signOf(log.value) : undefined;
}

function signOf(line: string | undefined): LastWork["sign"] {
  const [who, at] = line?.split("\0") ?? [];
  return who && at ? { who, at } : undefined;
}
