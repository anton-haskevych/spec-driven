import { prClaimGroup } from "../claims/pr-claim";
import type { ClaimStatus } from "../claims/rules";
import type { Result } from "../core/result";
import { HOLD_LABEL, type PrRow } from "../pr/checks/rollup";
import type { PrDoc } from "../plan/docs/pr-doc";
import type { FlightNext, FlightRow, PrCell } from "./model";

export interface FlightPrInputs {
  prs: Result<readonly PrRow[]> | "local";
  workspaces: readonly { path: string; branch?: string }[];
  prLinks: ReadonlyMap<string, readonly number[]>;
  // Absent: no spec is on the board.
  prDocs?: ReadonlyMap<string, readonly PrDoc[]>;
  claims: readonly { status: ClaimStatus; claim: { spec: string; phase: string } }[];
}

// Build the babysitter index once, including claims outside the displayed rows.
export function flightPrFor(inputs: FlightPrInputs): (row: FlightRow) => FlightRow {
  const { prs } = inputs;
  if (prs === "local") return (row) => row;
  if (!prs.ok) return (row) => ({ ...row, pr: "unknown" });
  const babysat = babysatGroups(inputs);
  return (row) => {
    const branch = inputs.workspaces.find((workspace) => workspace.path === row.workspace)?.branch;
    const cell = byBranch(prs.value, branch) ?? byLinks(prs.value, inputs.prLinks.get(row.spec) ?? []);
    if (!cell) return { ...row };
    // A lane's PR is the shared one, so its sitter holds the shared group.
    const groups = [...(row.prGroup ? [row.prGroup] : []), ...(inputs.prDocs?.get(row.spec) ?? []).filter((doc) => doc.number === cell.number).map((doc) => doc.group)];
    if (!cell.state && groups.some((group) => babysat.has(groupKey(row.spec, group)))) return { ...row, pr: { ...cell, babysitting: true }, next: "babysitting" };
    return { ...row, pr: cell, next: prNext(cell) ?? row.next };
  };
}

// Unknown counts: unreadable session files must not turn a babysat PR into a "merge" row.
const BABYSITTING: ReadonlySet<ClaimStatus> = new Set(["live", "remote", "unknown"]);

function babysatGroups(inputs: FlightPrInputs): Set<string> {
  return new Set(
    inputs.claims.flatMap(({ claim, status }) => {
      const group = prClaimGroup(claim.phase);
      return group !== undefined && BABYSITTING.has(status) ? [groupKey(claim.spec, group)] : [];
    }),
  );
}

function groupKey(spec: string, group: string): string {
  return `${spec}\0${group}`;
}

// pr-opening.md lists links oldest first.
export function linkedPrs(prs: readonly PrRow[], links: readonly number[]): PrRow[] {
  const listed = links.toReversed().flatMap((number) => prs.filter((pr) => pr.number === number));
  return [...listed.filter((pr) => pr.state === "OPEN"), ...listed.filter((pr) => pr.state !== "OPEN")];
}

export function toPrCell(pr: PrRow): PrCell {
  const base: PrCell = { number: pr.number, listed: true, ...(pr.draft ? { draft: true } : {}) };
  if (pr.state !== "OPEN") return { ...base, state: pr.state === "MERGED" ? "merged" : "closed" };
  const reviewed = { ...base, ...reviewState(pr) };
  if (!pr.checks) return reviewed;
  const { pass, fail, cancel, queued, running } = pr.checks.counts;
  return { ...reviewed, failing: fail + cancel, pending: queued + running, passing: pass, verdict: pr.checks.verdict.kind };
}

function reviewState(pr: PrRow): Pick<PrCell, "held" | "review"> {
  const held = pr.labels?.includes(HOLD_LABEL) ? { held: true as const } : {};
  return pr.review === "approved" || pr.review === "changes-requested" ? { ...held, review: pr.review } : held;
}

function byBranch(prs: readonly PrRow[], branch: string | undefined): PrCell | undefined {
  if (!branch) return undefined;
  const newestFirst = prs.filter((pr) => pr.branch === branch && !pr.fork).toSorted((a, b) => b.number - a.number);
  const chosen = newestFirst.find((pr) => pr.state === "OPEN") ?? newestFirst[0];
  return chosen && toPrCell(chosen);
}

function byLinks(prs: readonly PrRow[], links: readonly number[]): PrCell | undefined {
  const [chosen] = linkedPrs(prs, links);
  if (chosen) return toPrCell(chosen);
  const newest = links.at(-1);
  return newest === undefined ? undefined : { number: newest, listed: false };
}

// A held PR never reads "merge": it waits for the user's review, whatever its checks say.
function prNext(cell: PrCell): FlightNext | undefined {
  if (cell.state) return undefined;
  if (cell.review === "changes-requested") return "changes requested";
  if (cell.held && cell.review === "approved") return "approved";
  if (cell.verdict === "red" || cell.verdict === "cancelled") return "fix CI";
  if (cell.held) return "awaiting review";
  return cell.verdict === "green" && !cell.draft ? "merge" : undefined;
}
