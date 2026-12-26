import type { SpecNode } from "../graph/nodes";
import type { SpecState } from "../core/spec-state";
import { githubInstant } from "../pr/release-github";
import type { PrRow } from "../pr/checks/rollup";
import type { MergeEvidence } from "./delivery-history";
import type { PrDoc } from "./docs/pr-doc";
import { owedMerges, type OwedMerge } from "./merge-proof";
import { prObservedOfRow } from "./pr-observed";
import { ownsPr, prDocAfter, staleForDoc, type IsAncestor, type PrObserved, type PrSighting } from "./pr-sync";
import type { PlanSource } from "./read-plans";

// The board's PR documents beside what GitHub says about those PRs.

export interface SeenPrDocs {
  // Spec → its PR documents as GitHub now has them; only specs on layout 2.
  docs: Map<string, PrDoc[]>;
  // The documents that differ from GitHub, to write back.
  sightings: PrSighting[];
}

export type StaleForDoc = (spec: string, doc: PrDoc, seen: PrObserved) => boolean;

export function seenPrDocs(specs: readonly string[], prs: (spec: string) => readonly PrDoc[] | undefined, rows: readonly PrRow[], stale: StaleForDoc): SeenPrDocs {
  const docs = new Map<string, PrDoc[]>();
  const sightings: PrSighting[] = [];
  for (const spec of specs) {
    const current = prs(spec);
    if (!current) continue;
    docs.set(
      spec,
      current.map((doc) => {
        const found = rowForDoc(doc, rows, (row) => !stale(spec, doc, prObservedOfRow(row)));
        const seen = found ? prObservedOfRow(found) : undefined;
        const after = seen ? prDocAfter(doc, seen) : undefined;
        if (seen && after) sightings.push({ spec, seen });
        return after ?? doc;
      }),
    );
  }
  return { docs, sightings };
}

// A branch can carry a closed PR and a newer one: the open one is the group's, else the newest.
export function rowForDoc(doc: PrDoc, rows: readonly PrRow[], keep: (row: PrRow) => boolean = () => true): PrRow | undefined {
  const candidates = rows.filter((row) => ownsPr(doc, row) && keep(row));
  const open = candidates.find((row) => row.state === "OPEN");
  return open ?? candidates.toSorted((a, b) => b.number - a.number)[0];
}

export interface SeenWorld {
  states: ReadonlyMap<string, SpecState>;
  nodes: ReadonlyMap<string, SpecNode>;
  plans: PlanSource;
  rows: readonly PrRow[];
  defaultBranch?: string;
}

// What GitHub shows and the board doesn't have yet: newer PR documents, and merges a phase can be credited with.
export function unrecordedPrs({ states, nodes, plans, rows, defaultBranch }: SeenWorld, isAncestor: IsAncestor, evidence: MergeEvidence): SeenPrDocs & { merged: OwedMerge[] } {
  const stale: StaleForDoc = (spec, doc, seen) => {
    const joined = plans.joined(spec);
    return joined !== undefined && staleForDoc(joined.spec, doc, seen, isAncestor, defaultBranch);
  };
  const { docs, sightings } = seenPrDocs([...states.keys()], plans.prs, rows, stale);
  const endedAt = (number: number, doc: PrDoc) => githubInstant(rows.find(row => row.number === number && row.state === "MERGED"
    && row.base === defaultBranch && row.headRefOid === doc.headRefOid && row.mergeCommit === doc.mergedSha)?.mergedAt);
  const merged = owedMerges({ states, nodes, joined: plans.joined, prs: (spec) => withReplacedMerges(docs.get(spec), plans.prs(spec)) }, evidence, endedAt);
  return { docs, sightings, merged };
}

// A newer PR's number replaces a merged one's on the same document. Until that is written, the older merge can be proven.
function withReplacedMerges(seen: readonly PrDoc[] | undefined, recorded: readonly PrDoc[] = []): readonly PrDoc[] {
  if (!seen) return recorded;
  return [...seen, ...recorded.filter((doc) => doc.state === "merged" && !seen.some(({ number }) => number === doc.number))];
}
