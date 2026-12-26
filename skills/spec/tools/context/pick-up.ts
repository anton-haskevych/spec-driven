import { hostname } from "node:os";
import { remoteHeldClaims, type RemoteHeld } from "../claims/held";
import { remoteHolderName } from "../claims/holder";
import type { HeldPhases } from "../claims/live";
import type { HeldClaim } from "../claims/rules";
import { authorName, gitAt } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { rowKey } from "../core/row-key";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import type { ReadSpecFile } from "../core/spec-docs";
import type { PhaseState, SpecState } from "../core/spec-state";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { crewId } from "../runtime/identity";
import { lostPhaseOf } from "../sessions/phase-folders";
import { fromHub } from "../workspaces/clone-hub";
import { sameActor, type SessionActor } from "../sessions/session-doc";
import type { PlanSource } from "../plan/read-plans";
import { branchOf, specLayout } from "../pr/groups";
import { pinDefault, type Pin } from "../publish/snapshot";
import { listCopies, type CopyRef, type FoundCopy } from "../sync/read-copies";
import { branchDocuments, type BranchDocuments } from "./branch-documents";
import { holderSign, lastContributor } from "./last-sign";
import { holderActor, registeredWriter } from "./phase-work";
import { lastWorkLine, type LastWork } from "./last-work";
import { copiesFor, copyLine, copyOf } from "./saved-edits";
import type { SpecFolder } from "../core/spec-folders";

// What a pack asks origin. A route that must stay offline has none.
export interface OriginReads {
  claims(projectDir: string): Promise<RemoteHeld>;
  branch(projectDir: string, branch: string): Promise<Pin>;
  copies(projectDir: string, spec: string): Promise<Result<CopyRef[]>>;
}

export function systemOriginReads(runner: Runner, network: AsyncRunner): OriginReads {
  return {
    claims: (projectDir) => Promise.resolve(remoteHeldClaims(gitAt(projectDir, runner))),
    branch: (projectDir, branch) => Promise.resolve(pinDefault(gitAt(projectDir, runner), branch, NETWORK)),
    copies: (projectDir, spec) => listCopies(network, projectDir, spec),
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
  observer?: SessionActor;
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

// What others did on these phases and didn't commit.
export function savedWork({ projectDir, runner, state, now }: Pick<Before, "projectDir" | "runner" | "state" | "now">, phases: readonly PhaseState[], listed: Result<CopyRef[]>): { copies: FoundCopy[]; activity: FoundCopy[]; lines: string[] } {
  const git = gitAt(projectDir, runner), me = authorName(git), { copies, activity, problem } = copiesFor(git, phases.filter(({ done }) => !done).map(({ id }) => id), listed, hostname());
  return { copies, activity, lines: [...copies.map((copy) => copyLine(state.spec.name, copy, me, now)), ...(problem === undefined ? [] : [problem])] };
}

// `choose` names the phase the pack is about. It is asked again once the newer documents are read.
export async function pickUp(before: Before, choose: (state: SpecState<SpecFolder>, held: HeldPhases) => PhaseState | undefined, origin?: OriginReads): Promise<PickedUp> {
  // Asked beside the other questions, so it costs no time of its own.
  const listed = origin?.copies(before.projectDir, before.state.spec.name), claims = await claimsElsewhere(before.projectDir, origin);
  // Origin decides: its holder replaces a stale local one.
  const held = new Map([...before.held, ...claims.claims.flatMap(({ claim, holder }) => holder ? [[rowKey(claim), remoteHolderName({ claim, holder })] as const] : [])]);
  const facts: Facts = { ...before, held, claims };
  const elsewhereIn = (state: SpecState<SpecFolder>) => state.phases.filter((phase) => !phase.done && claimOn(claims, state.spec.name, phase.id));
  const target = choose(before.state, held) ?? elsewhereIn(before.state)[0];
  const pins = new Map<string, Promise<Pin>>();
  const pin = origin && ((branch: string) => {
    const result = pins.get(branch) ?? origin.branch(before.projectDir, branch);
    pins.set(branch, result);
    return result;
  });
  const documents = target && pin && await documentsOf(target, facts, pin);
  const state = documents?.read ? before.plans.state(before.state.spec, documents.read) : before.state;
  const elsewhere = elsewhereIn(state);
  const about = new Set([choose(state, held), ...elsewhere].filter((phase) => phase !== undefined));
  const left = listed ? savedWork(before, [...about], await listed) : { lines: [], copies: [], activity: [] };
  const work = await Promise.all([...about].map(async (phase) => {
    const remote = claimOn(claims, state.spec.name, phase.id);
    const branch = remote?.claim.branch;
    const pinned = branch && pin ? await pin(branch) : undefined;
    const tip = remote ? pinned?.ok ? pinned.value : undefined : documents?.tip;
    return lastWorkOn(phase, { ...facts, state }, left, tip);
  }));
  const lines = [...work, ...left.lines, claims.problem, documents?.note].filter((line) => line !== undefined);
  return { lines, state, held, elsewhere, ...(documents?.read && { read: documents.read }) };
}

// The documents of the branch this phase was worked on: where its holder is, else its PR group's.
async function documentsOf(phase: PhaseState, { runner, plans, state, claims }: Facts, pin: (branch: string) => Promise<Pin>): Promise<BranchDocuments | undefined> {
  const { name, dir } = state.spec;
  const claimed = claimOn(claims, name, phase.id)?.claim.branch;
  if (!claimed && !phase.code) return undefined;
  const layout = specLayout(state, plans.joined(name)?.spec.specBranch);
  const branch = claimed ?? branchOf(layout, phase.edges.pr ?? DEFAULT_PR_GROUP);
  // After a squash merge the old branch would bring back what main removed since.
  if (plans.prs(name)?.some((pr) => pr.branch === branch && pr.state === "merged")) return undefined;
  return branchDocuments(dir, branch, await pin(branch), runner);
}

function claimOn({ claims }: ClaimsElsewhere, spec: string, phase: string): HeldClaim | undefined {
  return claims.find(({ claim }) => claim.spec === spec && claim.phase === phase);
}

function lastWorkOn(phase: PhaseState, from: Facts, { copies, activity }: ReturnType<typeof savedWork>, tip?: string): string | undefined {
  const { projectDir, runner, plans, state, claims, held, observer, now } = from;
  const spec = state.spec.name;
  if (phase.done) return undefined;
  const git = gitAt(projectDir, runner);
  const source = { git, plans, folder: gitAt(state.spec.dir, runner), tip };
  const remote = claimOn(claims, spec, phase.id);
  const label = held.get(rowKey({ spec, phase: phase.id }));
  const last = label === undefined ? lastContributor(source, spec, phase.id) : undefined;
  const actor = remote?.holder ? holderActor(remote.claim, remote.holder) : last?.actor;
  if (actor && observer && sameActor(actor, observer)) return undefined;
  const session = actor && registeredWriter(plans, spec, actor, remote?.holder?.user ?? last?.who);
  const counts = phase.summary?.deliverables;
  const facts: LastWork = {
    phase: phase.id,
    ...(counts && { tasks: { done: counts.checked, total: counts.checked + counts.unchecked } }),
    ...(phase.summary?.nextRun[0] && { next: phase.summary.nextRun[0].replace(/\.$/, "") }),
    // A copy says it better.
    ...(session && !copies.some((copy) => copyOf(copy, { phase: phase.id, session: crewId(session.ref), host: session.host, person: session.who })) && { left: session }),
    claimsRead: claims.checked,
    me: authorName(git),
    now,
  };
  if (remote?.holder) {
    const lost = observer && fromHub(git, (hub, project) => lostPhaseOf(hub, project, crewId(observer.ref), remote.claim));
    const holder = { who: remote.holder.user, host: remote.holder.host, displaced: !!lost };
    const sign = holderSign(source, { claim: remote.claim, holder: remote.holder }, activity);
    return lastWorkLine({ ...facts, holder, sign: { who: holder.who, at: sign.at } });
  }
  if (label !== undefined) return lastWorkLine({ ...facts, holder: { who: label } });
  const sign = last && { who: last.who ?? session?.who ?? last.displayAuthor ?? "Someone", at: last.at };
  return lastWorkLine({ ...facts, sign });
}
