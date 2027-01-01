import { hostname } from "node:os";
import { remoteHolderName } from "../claims/holder";
import type { HeldPhases } from "../claims/live";
import type { HeldClaim } from "../claims/rules";
import { authorName, gitAt } from "../core/git";
import { provenIn } from "../core/contains-commit";
import { rowKey } from "../core/row-key";
import type { Runner } from "../core/run";
import type { ReadSpecFile } from "../core/spec-docs";
import type { PhaseState, SpecState } from "../core/spec-state";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { crewId } from "../runtime/identity";
import { lostPhaseOf } from "../sessions/phase-folders";
import { fromHub } from "../workspaces/clone-hub";
import { sameActor, type SessionActor } from "../sessions/session-doc";
import type { PlanSource } from "../plan/read-plans";
import { branchOf, specLayout } from "../pr/groups";
import type { FoundCopy } from "../sync/read-copies";
import { branchDocuments, type BranchDocuments } from "./branch-documents";
import { holderSign, lastContributor } from "./last-sign";
import { holderActor, registeredWriter } from "./phase-work";
import { lastWorkLine, type LastWork } from "./last-work";
import type { OnOrigin } from "./on-origin";
import { copiesFor, copyLine, copyOf, notHereLine } from "./saved-edits";
import type { SpecFolder } from "../core/spec-folders";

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

type Facts = Before & { origin?: OnOrigin };
type Left = ReturnType<typeof savedWork>;

// What others did on these phases and didn't commit.
export function savedWork({ projectDir, runner, state, now }: Pick<Before, "projectDir" | "runner" | "state" | "now">, phases: readonly PhaseState[], origin: Pick<OnOrigin, "copies">): { copies: FoundCopy[]; activity: FoundCopy[]; lines: string[] } {
  const git = gitAt(projectDir, runner), me = authorName(git), spec = state.spec.name, { found, missing } = origin.copies(spec, phases.filter(({ done }) => !done).map(({ id }) => id));
  const { copies, activity, problem } = copiesFor(git, found, hostname());
  return { copies, activity, lines: [...copies.map((copy) => copyLine(spec, copy, me, now)), ...new Set(missing.map(({ phase }) => notHereLine(spec, phase))), ...(problem === undefined ? [] : [problem])] };
}

// `choose` names the phase the pack is about. It is asked again once the newer documents are read. Without `origin` nothing is
// said about other computers.
export function pickUp(before: Before, choose: (state: SpecState<SpecFolder>, held: HeldPhases) => PhaseState | undefined, origin?: OnOrigin): PickedUp {
  const claims = origin?.claims ?? [];
  // Origin decides: its holder replaces a stale local one.
  const held = new Map([...before.held, ...claims.flatMap(({ claim, holder }) => holder ? [[rowKey(claim), remoteHolderName({ claim, holder })] as const] : [])]);
  const facts: Facts = { ...before, held, ...(origin && { origin }) };
  const elsewhereIn = (state: SpecState<SpecFolder>) => state.phases.filter((phase) => !phase.done && claimOn(origin, state.spec.name, phase.id));
  const target = choose(before.state, held) ?? elsewhereIn(before.state)[0];
  const documents = target && origin && documentsOf(target, facts, origin);
  const state = documents?.read ? before.plans.state(before.state.spec, documents.read) : before.state;
  const elsewhere = elsewhereIn(state);
  const about = [...new Set([choose(state, held), ...elsewhere].filter((phase) => phase !== undefined))];
  const left: Left = origin ? savedWork(before, about, origin) : { lines: [], copies: [], activity: [] };
  const work = about.map((phase) => {
    const remote = claimOn(origin, state.spec.name, phase.id), branch = remote?.claim.branch;
    const newest = branch ? origin?.branch(branch) : undefined;
    return lastWorkOn(phase, { ...facts, state }, left, remote ? newest?.ok ? newest.value : undefined : documents?.tip);
  });
  const problem = origin?.problem && `Claims of other machines were not checked: ${origin.problem}.`;
  return { lines: [...work, ...left.lines, problem, documents?.note].filter((line) => line !== undefined), state, held, elsewhere, ...(documents?.read && { read: documents.read }) };
}

// The documents of the branch this phase was worked on: where its holder is, else its own place's or its PR group's.
function documentsOf(phase: PhaseState, { runner, plans, state }: Facts, origin: OnOrigin): BranchDocuments | undefined {
  const { name, dir } = state.spec;
  const claimed = claimOn(origin, name, phase.id)?.claim.branch;
  const layout = specLayout(state, plans.joined(name)?.spec.specBranch);
  const own = layout.ownPlaces.get(phase.id)?.branch;
  if (!claimed && !own && !phase.code) return undefined;
  const branch = claimed ?? own ?? branchOf(layout, phase.edges.pr ?? DEFAULT_PR_GROUP);
  // After a squash merge the old branch would bring back what main removed since. One that started again has the merge. The
  // board knows every merge, also one that this computer never saw GitHub's answer about.
  const tip = origin.branch(branch), hasMerge = (merge: string | undefined) => merge !== undefined && tip.ok && provenIn(gitAt(dir, runner), tip.value, merge);
  if (plans.prs(name)?.some((pr) => pr.branch === branch && pr.state === "merged" && !hasMerge(pr.mergedSha))) return undefined;
  return branchDocuments(dir, branch, tip, runner);
}

function claimOn(origin: OnOrigin | undefined, spec: string, phase: string): HeldClaim | undefined {
  return origin?.claims.find(({ claim }) => claim.spec === spec && claim.phase === phase);
}

function lastWorkOn(phase: PhaseState, from: Facts, { copies, activity }: Left, tip?: string): string | undefined {
  const { projectDir, runner, plans, state, origin, held, observer, now } = from;
  const spec = state.spec.name;
  if (phase.done) return undefined;
  const git = gitAt(projectDir, runner);
  const source = { git, plans, folder: gitAt(state.spec.dir, runner), tip };
  const remote = claimOn(origin, spec, phase.id);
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
    claimsRead: origin?.isFresh === true,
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
