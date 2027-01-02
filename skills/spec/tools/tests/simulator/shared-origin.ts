import type { RemoteClaim } from "../../claims/remote-payload";
import type { RemotePort } from "../../claims/remote";
import { specDocPath } from "../../plan/kinds";
import { serializeDoc } from "../../record/document";
import { BOARD_LAYOUT, META_PATH, RELEASE_LAYOUT } from "../../record/layout";
import type { RemoteState } from "../../sync/fetch";
import { docOf, fakeRecord, seedRecord } from "../fake-record";
import { fakeRemote } from "../fake-remote";
import { joinedDocs, phaseDoc, releaseRequest, sealedRelease } from "../record-factories";

// One origin for the computers of two people: the board, the claims and which commits it has. What a push does there and
// what its sender hears are two things.

export const SPECS = ["alpha", "beta"] as const, PHASES = ["1", "2"] as const, TASKS = ["1", "2", "3"] as const;
export interface Phase { spec: (typeof SPECS)[number]; phase: (typeof PHASES)[number] }

// "lost": it arrives and nobody hears. "late": it arrives with `arrive`, unless something else came first. "dies": it
// arrives, and the process that pushed is gone. "dies first": that process is gone before anything left.
export type Trouble = "lost" | "late" | "dies";
export type ClaimTrouble = Trouble | "dies first";
export class Died extends Error {}

// `edits`: a version of each file. `path` and `made`: the folder it is from.
export interface FolderCopy { sha: string; path: string; made: number; edits: Readonly<Record<string, number>>; commits: readonly string[] }

// Whether this computer reaches origin.
interface Line { offline: boolean }

const NO_ANSWER = { kind: "offline", reason: "no answer" } as const;
const UNREACHABLE = { kind: "offline", reason: "origin unreachable" } as const;

const phaseDocs = PHASES.map((id) => phaseDoc({ id, file: `phases/phase-${id}.md`, tasks: TASKS.map((n) => ({ id: `${id}.${n}`, text: `task ${n}`, done: false })) }));
export const FIRST_BOARD: Record<string, unknown> = Object.assign({}, ...SPECS.map((spec) => joinedDocs(spec, phaseDocs, { layout: RELEASE_LAYOUT })));

// No push of ours is under way for longer.
const LONGEST_PUSH_MS = 60_000;

export function sharedOrigin(now: () => number, first = FIRST_BOARD) {
  const record = fakeRecord(), claims = fakeRemote();
  seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...first });
  const alpha = () => docOf(record, specDocPath("alpha")) as { release?: unknown };
  let landed = new Set<string>(), landedAt: string | undefined;
  const onItsWay: { since: number; arrives(): void }[] = [];

  const origin = {
    first, record, claims,
    // Of the ticks: those it has, and those whose branch was rewritten before they could go.
    commits: new Set<string>(), rewritten: new Set<string>(),
    // How often a release was asked for, sealed or ended.
    releases: 0,
    // What happens to the next push of each kind.
    trouble: { board: undefined as Trouble | undefined, claims: undefined as ClaimTrouble | undefined, work: undefined as "lost" | "dies" | undefined },
    // Of the work in folders: the commits of each branch, the copies of what nobody committed, and the PRs.
    branches: new Map<string, string[]>(), copies: new Map<string, FolderCopy>(), pulls: [] as { number: number; headRefName: string; baseRefName: string; state: "OPEN" | "MERGED" | "CLOSED"; isDraft: boolean; mergeCommit?: { oid: string } }[],
    // Called when a claim's ref goes, with the claim.
    freed: (_: RemoteClaim) => {},
    // Called when a claim is there.
    arrived: (_: RemoteClaim) => {},
    // Called when somebody else's claim takes its place.
    replaced: (_: RemoteClaim) => {},
    arrive() {
      record.arrive();
      for (const { since, arrives } of onItsWay.splice(0)) if (now() - since <= LONGEST_PUSH_MS) arrives();
    },
    // `sealed`: the shared branch of alpha doesn't move any more.
    release(state: "asked" | "sealed" | undefined) {
      origin.releases++;
      const { release: _, ...spec } = alpha();
      const release = state && releaseRequest({ pr: 7, ...(state === "sealed" && { sealed: sealedRelease({ branch: "feat/alpha" }) }) });
      record.landFromAnotherMachine([{ path: specDocPath("alpha"), text: serializeDoc({ ...spec, ...(release && { release }) }) }], "record: release");
    },
    isHeld: () => alpha().release !== undefined,
    // The markers of all changes on the board, oldest first, however often each is there.
    markers(): string[] {
      const found: string[] = [];
      for (let at = record.tip; at !== undefined; at = record.commits.get(at)!.parent) found.push(.../^Spec-Change: (\S+)$/m.exec(record.commits.get(at)!.message)?.slice(1) ?? []);
      return found.reverse();
    },
    has(marker: string) {
      if (landedAt !== record.tip) [landed, landedAt] = [new Set(origin.markers()), record.tip];
      return landed.has(marker);
    },
    holderOf: ({ spec, phase }: { spec: string; phase: string }) => claims.refs.get(`${spec}/${phase}`),
    boardFor: (line: Line) => ({
      ...record,
      fetchTip: () => line.offline ? UNREACHABLE : record.fetchTip(),
      push(...given: Parameters<typeof record.push>) {
        if (line.offline) return UNREACHABLE;
        const { board: trouble } = origin.trouble;
        origin.trouble.board = undefined;
        record.nextPush = trouble === "dies" ? "lost" : trouble;
        const answer = record.push(...given);
        if (trouble === "dies") throw new Died();
        return answer;
      },
    }),
    claimsFor(line: Line): RemotePort {
      const push = (does: () => ReturnType<RemotePort["push"]>) => {
        if (line.offline) return UNREACHABLE;
        const { claims: trouble } = origin.trouble;
        origin.trouble.claims = undefined;
        if (trouble === "dies first") throw new Died();
        if (trouble === "late") {
          onItsWay.push({ since: now(), arrives: does });
          return NO_ANSWER;
        }
        const answer = does();
        if (trouble === "dies") throw new Died();
        return trouble ? NO_ANSWER : answer;
      };
      return {
        ...claims,
        fetch: () => line.offline ? { ok: false, reason: UNREACHABLE.reason } : claims.fetch(),
        push: (claim, lease) => push(() => {
          const had = origin.holderOf(claim.claim), answer = claims.push(claim, lease);
          if (answer.kind === "pushed" && had) origin.replaced(had);
          if (answer.kind === "pushed") origin.arrived(claim);
          return answer;
        }),
        remove: (spec, phase, sha) => push(() => {
          const had = origin.holderOf({ spec, phase }), answer = claims.remove(spec, phase, sha);
          if (answer.kind === "pushed" && had) origin.freed(had);
          return answer;
        }),
      };
    },
    // Everything at one moment, as sync/fetch.ts reads it.
    read(known: ReadonlySet<string>): RemoteState {
      const all = [...claims.refs].map(([key, claim]) => [key.replace("/", "#"), { ...claim, body: JSON.stringify({ ...claim.claim, holder: claim.holder }) }] as const);
      return { ...(record.tip && { record: record.tip }), branches: [], left: new Map(),
        claims: { ok: true, value: { shas: new Map(all.map(([key, { sha }]) => [key, sha])), read: all.flatMap(([, claim]) => known.has(claim.sha) ? [] : [claim]) } } };
    },
  };
  return origin;
}
export type SharedOrigin = ReturnType<typeof sharedOrigin>;
