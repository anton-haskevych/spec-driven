import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "../record/document";
import { supportsSpecLayout } from "../record/layout";
import { withoutUndefined } from "../core/read-fields";
import type { MergeMethod } from "../playbook/settings";
import type { RecordOp } from "../record/plan-writes";
import { pathsIn, type RecordView } from "../record/view";
import type { AskingPlan, RecordPlan } from "../record/write";
import { protectTracking } from "./live-candidates";
import { withDelivery, type Kept } from "./delivery-history";
import type { Delivery } from "./docs/delivery-doc";
import { readPrDoc, type PrDoc, type PrState } from "./docs/pr-doc";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import { isLaneGroup } from "./docs/spec-branch-rules";
import { readSpecDoc, type SpecBranch, type SpecDoc } from "./docs/spec-doc";
import { prDocPath, prDocsFolder, specDocPath } from "./kinds";

// `ready`: open, with CI not read; a green document stays green while its PR and head are the same.
export type PrSeenState = Exclude<PrState, "not-opened"> | "ready";

// `branch` and `number` find the PR group; the rest is copied onto its document.
export interface PrObserved {
  number: number;
  branch: string;
  // Absent: not asked, which rules nothing out.
  base?: string;
  // From another repository, whatever its branch is called.
  fork?: true;
  state: PrSeenState;
  headRefOid?: string;
  mergedAt?: string;
  mergedSha?: string;
  method?: MergeMethod;
  endedAt?: string;
}

export interface PrSighting {
  spec: string;
  seen: PrObserved;
  // What the PR carries, from the session that submitted it.
  delivery?: Delivery;
}

const SYNCED = ["number", "state", "headRefOid", "mergedAt", "mergedSha", "method"] as const;

export function githubPrState(state: string, isDraft: boolean, green?: boolean): PrSeenState {
  if (state === "MERGED") return "merged";
  if (state === "CLOSED") return "closed";
  if (isDraft) return "draft";
  if (green === undefined) return "ready";
  return green ? "green" : "open";
}

// A merged PR comes from its own state and head, never from ancestry: a squash merge isn't an ancestor.
export function prDocAfter(doc: PrDoc, seen: PrObserved): PrDoc | undefined {
  if (doc.number !== undefined && doc.number > seen.number) return;
  if (doc.number === seen.number && doc.state === "merged" && seen.state !== "merged") return;
  const base: PrDoc = seen.number === doc.number ? doc : { group: doc.group, branch: doc.branch, state: doc.state };
  const synced = { ...seen, state: stateAfter(doc, seen) };
  const after: PrDoc = withoutUndefined({ ...base, ...Object.fromEntries(SYNCED.map((key) => [key, synced[key] ?? base[key]])) });
  const same = Object.keys(after).length === Object.keys(doc).length && SYNCED.every((key) => after[key] === doc[key]);
  return same ? undefined : after;
}

function stateAfter(doc: PrDoc, seen: PrObserved): PrState {
  if (seen.state !== "ready") return seen.state;
  const sameHead = doc.number === seen.number && doc.headRefOid !== undefined && doc.headRefOid === seen.headRefOid;
  return doc.state === "green" && sameHead ? "green" : "open";
}

export type IsAncestor = (sha: string, of: string) => boolean;

// feat/<spec> can be shipped, deleted and cut again from main; GitHub still lists the old PR on that branch.
// The cut time covers a closed PR and a merge commit git hasn't fetched.
export function endedBeforeCut(cut: SpecBranch | undefined, pr: Pick<PrObserved, "state" | "mergedSha" | "endedAt">, isAncestor: IsAncestor): boolean {
  if (!cut || (pr.state !== "merged" && pr.state !== "closed")) return false;
  if (pr.mergedSha !== undefined && isAncestor(pr.mergedSha, cut.cutFrom)) return true;
  return cut.cutAt !== undefined && pr.endedAt !== undefined && Date.parse(pr.endedAt) < Date.parse(cut.cutAt);
}

// The PR that ships every lane is the one into the default branch. A merge anywhere else ships nothing.
export function staleForDoc(spec: Pick<SpecDoc, "specBranch">, doc: Pick<PrDoc, "group">, seen: PrObserved, isAncestor: IsAncestor, defaultBranch?: string): boolean {
  if (doc.group !== DEFAULT_PR_GROUP || !spec.specBranch) return false;
  const elsewhere = seen.base !== undefined && defaultBranch !== undefined && seen.base !== defaultBranch;
  return elsewhere || endedBeforeCut(spec.specBranch, seen, isAncestor);
}

// What archiveNames makes. Asked for each pair of a document and a PR, so it builds no list.
const ARCHIVE_NAME = /^pr(\d+)[b-z]?$/;

// A document a new delivery filed under its PR's number. That PR is history: no sighting changes it.
export function isArchivedPr(doc: Pick<PrDoc, "group" | "number">): boolean {
  return doc.number !== undefined && ARCHIVE_NAME.exec(doc.group)?.[1] === String(doc.number);
}

// A PR closed without a merge and then filed away: its branch is free for the next one.
export function isFiledClosedPr(docs: readonly PrDoc[] | undefined, pr: { number: number; state: string }): boolean {
  return pr.state === "CLOSED" && !!docs?.some((doc) => isArchivedPr(doc) && doc.number === pr.number);
}

// The first free name. A live group can be called pr23 while PR #23 ships, and a name has to stay one word to be claimable.
export function archiveGroup(number: number, taken: Iterable<string | undefined>): string | undefined {
  const used = new Set([...taken].map((group) => group?.toLowerCase()));
  return archiveNames(number).find((name) => !used.has(name));
}

function archiveNames(number: number): string[] {
  return ["", ..."bcdefghijklmnopqrstuvwxyz"].map((suffix) => `pr${number}${suffix}`);
}

// A group's PR is the one on its branch. A renamed branch is still found by the number of the PR that is under way.
// Never by commit: another PR can hold the same one.
export function ownsPr(doc: PrDoc, pr: Pick<PrObserved, "number" | "branch" | "fork">): boolean {
  if (pr.fork || isArchivedPr(doc)) return false;
  return doc.branch === pr.branch || (doc.number === pr.number && doc.state !== "merged");
}

export function matchPrDoc(docs: readonly PrDoc[], seen: Pick<PrObserved, "number" | "branch" | "fork">): PrDoc | undefined {
  const own = docs.filter((doc) => ownsPr(doc, seen));
  return own.find((doc) => doc.branch === seen.branch) ?? own[0];
}

export function readSpecPrDocs(view: RecordView, spec: string): PrDoc[] {
  return pathsIn(view, prDocsFolder(spec)).flatMap((path) => {
    const doc = readPrDoc(view.doc(path)).doc;
    return doc && path === prDocPath(spec, doc.group) ? [doc] : [];
  });
}

// Planned at the tip, so an open or merge someone else recorded meanwhile is compared, not overwritten blind.
export function prSyncPlan(sightings: readonly PrSighting[], isAncestor: Kept<IsAncestor>, observed?: RecordView, defaultBranch?: string): RecordPlan;
export function prSyncPlan(sightings: readonly PrSighting[], isAncestor: IsAncestor, observed?: RecordView, defaultBranch?: string): AskingPlan;
export function prSyncPlan(sightings: readonly PrSighting[], isAncestor: IsAncestor, observed?: RecordView, defaultBranch?: string): RecordPlan {
  let before = observed;
  return (view) => {
    before ??= view;
    const ops = new Map<string, RecordOp>(), tracking = new Set<string>();
    // A final PR changes its lanes too, and one of them can have news of its own. So the later one builds on the earlier.
    const changed = new Map<string, PrDoc>();
    let ended = false;
    for (const { spec, seen, delivery } of sightings) {
      const specDoc = readSpecDoc(view.doc(specDocPath(spec))).doc;
      if (!specDoc || specDoc.name !== spec) return { refused: `${spec} is not on the board` };
      if (!supportsSpecLayout(specDoc.layout)) return { refused: `unsupported layout for ${spec}` };
      const docs = readSpecPrDocs(view, spec).map((doc) => changed.get(prDocPath(spec, doc.group)) ?? doc);
      if (docs.some((doc) => isArchivedPr(doc) && doc.number === seen.number)) continue;
      const fresh = docs.filter((doc) => !staleForDoc(specDoc, doc, seen, isAncestor, defaultBranch));
      const doc = matchPrDoc(fresh, seen);
      if (!doc && fresh.length < docs.length) continue;
      if (!doc) return { refused: `PR #${seen.number} (${seen.branch}) matches no PR group of ${spec}` };
      const path = prDocPath(spec, doc.group);
      if (view.version(path) !== before.version(path)) return { refused: `${path} changed since observation` };
      const synced = prDocAfter(doc, seen);
      if (seen.state === "merged" && (synced ?? doc).number === seen.number) tracking.add(spec);
      const submitted = withDelivery(synced ?? doc, delivery);
      const after = isDeepStrictEqual(submitted, doc) ? undefined : submitted;
      const modeEnd = modeEndOps(specDoc, docs, after ?? doc);
      if (modeEnd.length && !samePrSet(before, view, spec)) return { refused: `${spec} changed since observation` };
      ended ||= modeEnd.length > 0;
      for (const op of [...(after ? [{ op: "replace", path, doc: after } as const] : []), ...modeEnd]) {
        ops.set(op.path, op);
        const made = op.op === "replace" && readPrDoc(op.doc).doc;
        if (made) changed.set(op.path, made);
      }
    }
    const made = [...ops.values()];
    protectTracking(view, tracking, made);
    return made.length === 0 ? { unchanged: true } : { ops: made.map((op) => withPrExtensions(view, op)), message: `${messageOf(sightings)}${ended ? " · spec-branch mode ended" : ""}` };
  };
}

function samePrSet(before: RecordView, view: RecordView, spec: string): boolean {
  const paths = (snapshot: RecordView) => snapshot.paths().filter((path) => path.startsWith(prDocsFolder(spec)) || path === specDocPath(spec));
  return paths(view).length === paths(before).length && paths(before).every((path) => view.version(path) === before.version(path));
}

function withPrExtensions(view: RecordView, op: RecordOp): RecordOp {
  if (op.op !== "replace" || !isPlainObject(op.doc)) return op;
  const raw = view.doc(op.path);
  if (!isPlainObject(raw)) return op;
  // A delivery describes one PR number, so it never follows the document to another.
  const extra = Object.entries(raw).filter(([key]) => key !== "delivery" && !SYNCED.some((field) => field === key));
  return { ...op, doc: { ...Object.fromEntries(extra), ...op.doc } };
}

// The final PR merged: every lane's work shipped in it, so each lane document becomes that merge (stage, cards and
// prune read their own lane's document, mode on or off) and the mode ends in the same write, whoever merged.
// A closed final PR keeps the mode: a reopen or a new PR from feat/<spec> still ships it.
function modeEndOps(spec: SpecDoc, docs: readonly PrDoc[], final: PrDoc): RecordOp[] {
  if (!spec.specBranch || final.group !== DEFAULT_PR_GROUP || final.state !== "merged") return [];
  const merged = lanesMergedBy(spec, docs, final);
  return [
    ...merged.filter((lane) => !docs.includes(lane)).map((lane): RecordOp => ({ op: "replace", path: prDocPath(spec.name, lane.group), doc: lane })),
    { op: "update", path: specDocPath(spec.name), patch: { specBranch: null } },
  ];
}

// The documents once their merged final PR is recorded. A board read knows the merge before it is written.
export function docsAfterMerge(spec: Pick<SpecDoc, "specBranch">, docs: readonly PrDoc[]): readonly PrDoc[] {
  const final = docs.find((doc) => doc.group === DEFAULT_PR_GROUP);
  return spec.specBranch && final?.state === "merged" ? lanesMergedBy(spec, docs, final) : docs;
}

function lanesMergedBy(spec: Pick<SpecDoc, "specBranch">, docs: readonly PrDoc[], final: PrDoc): PrDoc[] {
  return docs.map((doc) => {
    if (doc.state === "merged" || !isLaneGroup(spec.specBranch, doc.group)) return doc;
    const merged = laneMergedBy(doc, final);
    return sameDoc(doc, merged) ? doc : merged;
  });
}

// The final PR's head stays off the lane: a later sighting matched by head belongs to the final PR's document.
function laneMergedBy(lane: PrDoc, final: PrDoc): PrDoc {
  return withoutUndefined({ group: lane.group, branch: lane.branch, state: final.state, number: final.number, mergedAt: final.mergedAt, mergedSha: final.mergedSha, method: final.method });
}

function sameDoc(a: PrDoc, b: PrDoc): boolean {
  const keys = Object.keys(a) as Array<keyof PrDoc>;
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function messageOf(sightings: readonly PrSighting[]): string {
  const [first, ...rest] = sightings;
  if (!first || rest.length > 0) return `record: ${sightings.length} PRs synced from GitHub`;
  return `record: PR #${first.seen.number} of ${first.spec} is ${first.seen.state}`;
}
