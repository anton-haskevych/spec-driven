import { evidenceCell } from "./observed-sessions";
import { sameHost } from "../sessions/session-doc";
import { ownerOf, samePerson } from "../core/people";
import { appName, cloudLaunch } from "../runtime/identity";
import { isFinished, type SpecNode } from "../graph/nodes";
import { boardSessions, focusNow } from "./focus";
import type { BoardView } from "./observed";
import { toPrCell } from "./joins";
import type { Board, OwnedNow, OwnedSpec, PersonClaim, PersonPr, PersonSession, PersonWork } from "./model";
import { ME } from "./people";

type Matches = (name: string | undefined) => boolean;

const ENDED = new Set(["good-enough", "abandoned"]);

// One person across every spec, not focusWork's per-row buckets (craft → Don't extract).
export function personWork(inputs: BoardView, board: Board, who: string): PersonWork {
  const mine = who === ME || (board.me !== undefined && samePerson(who, board.me));
  const person = mine ? board.me : who;
  const local = "snapshot" in inputs ? inputs.prs === "local" : inputs.sessions === "local";
  const theirs: Matches = (name) => person !== undefined && name !== undefined && samePerson(name, person);
  const sessions = mine ? mySessions(inputs) : [];
  if (!local && "evidence" in inputs) for (const e of inputs.evidence) {
    if ((e.held?.status === "remote" || !sameHost(e.host, inputs.thisHost)) && theirs(e.person))
      sessions.push({ ...evidenceCell(e), spec: e.spec });
  }
  return {
    person: person ?? ME,
    mine,
    owns: ownedSpecs(inputs, board, theirs),
    onNow: liveClaims(inputs, theirs, mine, board),
    prs: authoredPrs(inputs, theirs),
    ...(!local && (mine || sessions.length) ? { sessions } : {}),
    ...(inputs.prs === "local" ? { local: true as const } : {}),
  };
}

function ownedSpecs(inputs: BoardView, board: Board, theirs: Matches): OwnedSpec[] {
  return [...inputs.nodes.values()]
    .filter((node) => theirs(ownerOf(node.meta)))
    .map((node) => ({ spec: node.spec.name, now: ownedNow(node, board, inputs) }))
    .toSorted((a, b) => Number(a.now.kind === "finished") - Number(b.now.kind === "finished") || a.spec.localeCompare(b.spec));
}

function ownedNow(node: SpecNode, board: Board, inputs: BoardView): OwnedNow {
  const now = focusNow(node, board.lanes, inputs);
  if (now.kind !== "none" || !isFinished(node)) return now;
  return { kind: "finished", status: ENDED.has(node.status ?? "") ? (node.status ?? "") : "done" };
}

// A remote claim never reads done (gotcha-remote-claims-never-read-as-done): base decides.
function liveClaims({ claims, states }: BoardView, theirs: Matches, mine: boolean, board: Board): PersonClaim[] {
  const doneOnBase = (spec: string, phase: string) => states.get(spec)?.phases.some((candidate) => candidate.id === phase && candidate.done) ?? false;
  return claims.flatMap((held): PersonClaim[] => {
    const { claim, status } = held;
    const holder = status === "remote" ? held.holder : undefined;
    const here = mine && (status === "live" || status === "unknown");
    const elsewhere = status === "remote" && theirs(holder?.user);
    if (!(here || elsewhere) || doneOnBase(claim.spec, claim.phase)) return [];
    const cloud = cloudLaunch(sessionOf(claim)) !== undefined;
    const app = cloud ? board.lanes.inFlight.find(row => row.cloud && row.spec === claim.spec && row.phase === claim.phase)?.app
      : "ref" in claim ? appName(claim.ref) : undefined;
    return [{ spec: claim.spec, phase: claim.phase, since: claim.claimedAt, ...(app && { app }), ...(elsewhere && holder ? { host: holder.host } : {}), ...(cloud && { cloud: true as const }) }];
  });
}

const sessionOf = (claim: BoardView["claims"][number]["claim"]) => "ref" in claim ? claim.ref.id : claim.sessionId;

function authoredPrs({ prs }: BoardView, theirs: Matches): PersonPr[] {
  if (prs === "local" || !prs.ok) return [];
  return prs.value.filter((pr) => pr.state === "OPEN" && theirs(pr.author)).map((pr) => ({ branch: pr.branch, cell: toPrCell(pr) }));
}

function mySessions(inputs: BoardView): PersonSession[] {
  const { bySpec, unattributed } = boardSessions(inputs);
  const placed = [...bySpec].flatMap(([spec, found]) => found.map((session) => ({ ...session, spec })));
  return [...placed, ...unattributed];
}
