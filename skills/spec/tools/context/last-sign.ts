import type { RemotePayload } from "../claims/remote-payload";
import { gitAt, type Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import type { AsyncRunner, Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import type { PlanSource } from "../plan/read-plans";
import { pinDefault } from "../publish/snapshot";
import { recordViewOf } from "../record/read";
import { sameActor } from "../sessions/session-doc";
import { listCopies, readCopies, type FoundCopy } from "../sync/read-copies";
import { actionsOf, holderActor, type PhaseAction } from "./phase-work";
import { recordWork, WORK_WALK } from "./record-work";
import { copyOf } from "./saved-edits";

export interface Sign { at: string; what: string }

const RECENT_MS = 60 * 60_000;
export const isRecent = ({ at }: { at: string }, now: Date): boolean => now.getTime() - Date.parse(at) < RECENT_MS;

function newest<T extends { at: string }>(items: readonly T[]): T | undefined {
  return items.filter(item => Number.isFinite(Date.parse(item.at))).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
}

function commits(git: Git, tips: string[], paths: string[] = []) {
  const log = git.out(["log", WORK_WALK, "--format=%an%x00%aI", ...tips, "--", ...paths], { env: { GIT_NO_LAZY_FETCH: "1" } });
  return log.ok ? log.value.split("\n").flatMap(line => {
    const [who, at] = line.split("\0");
    return who && at ? [{ who, at }] : [];
  }) : [];
}

interface Source {
  git: Git;
  plans: PlanSource;
  folder?: Git;
  tip?: string;
}

function phaseWork({ git, plans, folder }: Source, spec: string, phase: string, tips: string[]): PhaseAction[] {
  const doc = plans.joined(spec)?.phases.find(({ id }) => id === phase);
  if (doc) {
    const head = recordViewOf(plans.record)?.tip;
    const past = head?.kind === "at" ? recordWork(git, head.sha, spec, phase) : [];
    return [...past, ...actionsOf(doc)];
  }
  if (!folder || !tips.length) return [];
  return commits(folder, tips, [phaseInFlightFile(phase)]).map(work => ({ ...work, what: "a note" }));
}

export function lastContributor(source: Source, spec: string, phase: string) {
  return newest(phaseWork(source, spec, phase, source.tip ? ["HEAD", source.tip] : ["HEAD"]));
}

function latestHolderActivity({ claim, holder }: RemotePayload, work: PhaseAction[], copies: readonly FoundCopy[]): Sign {
  const actor = holderActor(claim, holder);
  const taken = { at: claim.claimedAt, what: "took the phase" };
  const own = work.filter(action => action.actor ? actor && sameActor(action.actor, actor) : action.who === holder.user);
  const edits = copies.filter(copy => copyOf(copy, { phase: claim.phase, session: claim.sessionId, host: holder.host, person: holder.user }));
  return newest<Sign>([taken, ...own, ...edits.map(({ at }) => ({ at, what: "edits" }))]) ?? taken;
}

export function holderSign(source: Source, held: RemotePayload, copies: readonly FoundCopy[]): Sign {
  const { spec, phase, branch } = held.claim;
  const work = phaseWork(source, spec, phase, source.tip ? [source.tip] : []);
  if (branch && source.tip) {
    for (const commit of commits(source.git, [source.tip])) work.push({ ...commit, what: "a commit" });
  }
  return latestHolderActivity(held, work, copies);
}

export async function lastSignOf({ git, cwd, plans, runner, asyncRunner }: { git: Git; plans: PlanSource; cwd: string; runner: Runner; asyncRunner: AsyncRunner }, held: RemotePayload): Promise<Sign> {
  const { spec, phase, branch } = held.claim, listed = await listCopies(asyncRunner, cwd, spec);
  const pin = branch ? pinDefault(git, branch) : undefined;
  const folder = !plans.isJoined(spec) && resolveSpec(cwd, spec);
  const copies = listed.ok ? readCopies(git, listed.value.filter((ref) => ref.phase === phase)) : undefined;
  return holderSign({ git, plans, folder: typeof folder === "object" ? gitAt(folder.dir, runner) : undefined, tip: pin?.ok ? pin.value : undefined }, held, copies?.ok ? copies.value : []);
}
