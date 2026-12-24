import type { Claim } from "../claims/claim";
import type { Holder } from "../claims/holder";
import type { Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import type { AsyncRunner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import type { PlanSource } from "../plan/read-plans";
import { pinDefault } from "../publish/snapshot";
import { recordViewOf } from "../record/read";
import { readSessions } from "../sessions/list";
import { sameHost } from "../sessions/session-doc";
import { listCopies, readCopies, type FoundCopy } from "../sync/read-copies";

// The newest sign that somebody works on a phase. A laptop that sleeps gives none, so it only says when to ask first.

export interface Sign { at: string; what: string }
export interface Work { who: string; at: string }
interface Held { claim: Claim; holder: Holder }

const RECENT_MS = 60 * 60_000;
export const isRecent = ({ at }: { at: string }, now: Date): boolean => now.getTime() - Date.parse(at) < RECENT_MS;

// Sessions are deleted at hand-off, so the person comes from the record's own commits. A plan edit is no work on the phase.
const WORK = /^record: (?:tick|note) /;
const WORK_WALK = "50";

export function recordSign(git: Git, { record }: PlanSource, spec: string, phase: string): Work | undefined {
  const tip = recordViewOf(record)?.tip;
  if (tip?.kind !== "at") return undefined;
  const log = git.out(["log", `--max-count=${WORK_WALK}`, "--format=%an%x00%aI%x00%s", tip.sha, "--", phaseDocPath(spec, phase)]);
  return log.ok ? workOf(log.value.split("\n").find((line) => WORK.test(line.split("\0")[2] ?? ""))) : undefined;
}

export function noteSign(git: Git, phase: string, tip = "HEAD"): Work | undefined {
  const log = git.out(["log", "--max-count=1", "--format=%an%x00%aI", "HEAD", tip, "--", phaseInFlightFile(phase)]);
  return log.ok ? workOf(log.value) : undefined;
}

function workOf(line: string | undefined): Work | undefined {
  const [who, at] = line?.split("\0") ?? [];
  return who && at ? { who, at } : undefined;
}

export function sessionOf({ record }: PlanSource, { session, host }: { session: string; host?: string }) {
  const view = recordViewOf(record);
  return view && readSessions(view).find((doc) => doc.ref.id === session && (host === undefined || sameHost(doc.host, host)));
}

// Only the holder's own signs say whether the holder is still there.
export function holderSign(git: Git, plans: PlanSource, { claim, holder }: Held, copies: readonly FoundCopy[], work = recordSign(git, plans, claim.spec, claim.phase)): Sign {
  const log = claim.branch ? git.out(["log", "-1", "--format=%an%x00%cI", `refs/remotes/origin/${claim.branch}`, "--"]) : undefined, commit = log?.ok ? workOf(log.value) : undefined;
  const signs: (Sign | undefined | false)[] = [
    { at: claim.claimedAt, what: "took the phase" },
    { at: sessionOf(plans, { session: claim.sessionId, host: holder.host })?.lastWriteAt ?? "", what: "changed the board" },
    work?.who === holder.user && { at: work.at, what: "a tick or a note" },
    commit?.who === holder.user && { at: commit.at, what: "a commit" },
    ...copies.filter(({ phase, person, host }) => phase === claim.phase && person === holder.user && sameHost(host, holder.host)).map(({ at }) => ({ at, what: "edits" })),
  ];
  return signs.filter((sign): sign is Sign => !!sign && Number.isFinite(Date.parse(sign.at))).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? { at: claim.claimedAt, what: "took the phase" };
}

// For a command that is about to decide by it: origin is asked now.
export async function lastSignOf({ git, cwd, plans, asyncRunner }: { git: Git; cwd: string; plans: PlanSource; asyncRunner: AsyncRunner }, held: Held): Promise<Sign> {
  const { spec, phase, branch } = held.claim, listed = await listCopies(asyncRunner, cwd, spec);
  if (branch) pinDefault(git, branch);
  const copies = listed.ok ? readCopies(git, listed.value.filter((ref) => ref.phase === phase)) : undefined;
  return holderSign(git, plans, held, copies?.ok ? copies.value : []);
}
