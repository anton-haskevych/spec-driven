import type { Tip } from "../core/land-on-ref";
import type { Result } from "../core/result";
import { phaseDocPath } from "../plan/kinds";
import { blobVersion, parseDoc, serializeDoc } from "../record/document";
import { sessionOfPath } from "../record/git-history";
import { stepTo, storedTip, storeStep, type RecordHistory } from "../record/confirmed";
import { changesAt, type ChangesHere, type ChangesPlace } from "../record/changes-here";
import { unsentChanges } from "../record/unsent";
import { change } from "../hub/change";
import { giveBack } from "../hub/lease";
import { openHub, type Hub } from "../hub/open";
import { sendGroup } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { valueOf } from "./hub-fixture";
import { readTold, type RecordCommit } from "../record/event-rules";
import type { RecordReadPort } from "../record/read";
import type { RecordPort } from "../record/ref";
import { viewOfTexts, type RecordView } from "../record/view";
import { fakeRef, type FakeRef } from "./fake-ref";

export { viewOfTexts };

export function viewOf(docs: Record<string, unknown>, tip: Tip = { kind: "at", sha: "t1" }): RecordView {
  return viewOfTexts(new Map(Object.entries(docs).map(([path, doc]) => [path, serializeDoc(doc)])), tip);
}

export type FakeRecord = FakeRef & RecordPort & { fetchedAt: Date | undefined; observed?: { tip: string | undefined } };

// The in-memory record every later phase's tests use, held to the same contract as gitRecordPort
// (record-port-contract.ts): git's lease rules plus offline, busy and failed-fetch switches; absent by default.
export function fakeRecord(): FakeRecord {
  const ref = fakeRef();
  // A commit never changes, so its files are hashed once.
  const known = new Map<string, string>(), hashed = new Set<string>();
  const blobs = () => {
    for (const [sha, { files }] of ref.commits) {
      if (hashed.has(sha)) continue;
      hashed.add(sha);
      for (const text of files.values()) known.set(blobVersion(text), text);
    }
    return known;
  };
  return Object.assign(ref, {
    retryPause: async () => {},
    fetchedAt: undefined as Date | undefined,
    blobIdsByPath: (tip: string) => ({ ok: true as const, value: new Map([...ref.filesAt(tip)].map(([path, text]) => [path, blobVersion(text)])) }),
    readBlob(version: string): Result<string> {
      const text = blobs().get(version);
      return text === undefined ? { ok: false, reason: `can't read record blob ${version}` } : { ok: true, value: text };
    },
    readBlobs(versions: readonly string[]): Result<Map<string, string>> {
      const known = blobs();
      const texts = new Map<string, string>();
      for (const version of versions) {
        const text = known.get(version);
        if (text === undefined) return { ok: false, reason: `record blob ${version} is missing` };
        texts.set(version, text);
      }
      return { ok: true, value: texts };
    },
  });
}

// What a clone that fetched everything reads from the record's commits.
export function historyOf(record: FakeRecord): RecordHistory {
  const chain = (from: string | undefined): string[] => {
    const parent = from === undefined ? undefined : record.commits.get(from)?.parent;
    return from === undefined ? [] : [from, ...chain(parent)];
  };
  const commitAt = (sha: string): RecordCommit => {
    const { parent, files, message } = record.commits.get(sha)!, before = record.filesAt(parent);
    const paths = [...new Set([...before.keys(), ...files.keys()])].filter((path) => before.get(path) !== files.get(path));
    const marker = /^Spec-Change: (\S+)$/m.exec(message)?.[1];
    const bySession = paths.flatMap(sessionOfPath)[0], told = [...message.matchAll(/^Spec-Told: (.+)$/gm)].flatMap(([, line]) => readTold(line!) ?? []);
    return { ...(told.length && { told }), person: /^Person: (.+)$/m.exec(message)?.[1] ?? "anton", subject: message.split("\n")[0] ?? "", paths, ...(bySession && { bySession }), ...(marker && { marker }) };
  };
  return {
    contains: (tip, commit) => chain(tip).includes(commit),
    commits: (from, tip) => ({ ok: true, value: (from === undefined ? chain(tip) : chain(tip).slice(0, chain(tip).indexOf(from))).reverse().map(commitAt) }),
    documents(from, tip) {
      const files = record.filesAt(tip), before = record.filesAt(from);
      const paths = from === undefined ? [...files.keys()] : [...new Set([...before.keys(), ...files.keys()])].filter((path) => before.get(path) !== files.get(path));
      return { ok: true, value: paths.map((path) => {
        const text = files.get(path);
        return text === undefined ? { path } : { path, text, version: blobVersion(text) };
      }) };
    },
    versions: (path, from, tip) => ({ ok: true, value: !chain(tip).includes(from) ? "replaced" : [from, ...chain(tip).slice(0, chain(tip).indexOf(from)).reverse()]
      .flatMap((sha, index) => {
        const text = record.filesAt(sha).get(path), { marker, person, bySession } = commitAt(sha);
        return index > 0 && text === record.filesAt(record.commits.get(sha)?.parent).get(path) ? [] : [{ commit: sha, ...(text !== undefined && { text }), ...(index > 0 && { person, ...(marker && { marker }), ...(bySession && { bySession }) }) }];
      }) }),
  };
}

const projects = new WeakMap<FakeRecord, string>();
const projectOf = (record: FakeRecord) => projects.get(record) ?? projects.set(record, crypto.randomUUID()).get(record)!;
const unsentOf = (record: FakeRecord) => valueOf(fakeChanges(record).waiting());

// What this computer saved for the record, in the hub of the test run. A command begins right after a round, and who
// sends is there at once: with the record in reach a change has landed when the command answers.
export function fakeChanges(record: FakeRecord, commonDir = "/fake/.git"): ChangesHere {
  const project = projectOf(record);
  const read = (hub: Hub) => {
    if (record.offline || !record.tip) return;
    const from = valueOf(storedTip(hub, project)), waiting = new Set(valueOf(unsentChanges(hub, project)).map(({ marker }) => marker));
    const step = valueOf(stepTo(historyOf(record), project, from, record.tip, true, waiting));
    if (typeof step !== "string") valueOf(storeStep(hub, project, step));
  };
  const on: ChangesPlace["on"] = (work) => {
    const hub = valueOf(openHub());
    try { return work(hub); } finally { hub.close(); }
  };
  const start: ChangesPlace["start"] = async ({ turn }) => {
    const hub = valueOf(openHub());
    try {
      await sendGroup({ hub, project, record, history: () => historyOf(record), ...sendPlanning, now: Date.now, bringOlder: async () => new Map(), bring: () => ({ kind: record.offline ? "offline" : "pushed", reason: "origin unreachable" }),
        refresh: async () => record.offline ? "origin unreachable" : void read(hub) });
      if (turn) change(hub, (db) => (giveBack(db, turn), { ok: true, value: undefined, events: "bookkeeping" }));
    } finally { hub.close(); }
  };
  const changes = changesAt({ project, commonDir, on, start, pause: async () => {}, isThere: () => false });
  return { ...changes, save: (...asked) => (on((hub) => ({ ok: true, value: read(hub) })), changes.save(...asked)),
    saveOnce: (...asked) => (on((hub) => ({ ok: true, value: read(hub) })), changes.saveOnce(...asked)),
    letLeave: async (these) => (on((hub) => ({ ok: true, value: read(hub) })), await start({ project, commonDir, turn: { name: "", holder: "", epoch: 0 } }), valueOf(changes.waiting()).filter(these)) };
}

// Linked to the record as git links a clone's ports: one tracking ref, one fetched stamp.
export function fakeRecordReadPort(record: FakeRecord): RecordReadPort {
  return {
    fetchTip(shared) {
      const before = record.tracking, tip = record.fetchTip();
      if (tip.kind === "at" && tip.sha === shared) record.tracking = before;
      return tip;
    },
    // As right after a round, which is what a command begins with.
    shared() {
      const unsent = unsentOf(record);
      const { offline, tracking } = record;
      const sha = record.observed ? record.observed.tip : offline ? tracking : record.tip;
      if (offline && !sha) return { readAt: 0, unsent, problem: "origin unreachable" };
      return { readAt: offline ? 1 : Infinity, unsent, ...(offline && { problem: "origin unreachable" }), view: viewOfTexts(record.filesAt(sha), sha ? { kind: "at", sha } : { kind: "absent" }) };
    },
    unsent: () => unsentOf(record),
    blobIdsByPath: record.blobIdsByPath,
    readBlobs: record.readBlobs,
    trackingTip: () => record.tracking,
    lastFetched: () => record.fetchedAt,
    markFetched: (at) => {
      record.fetchedAt = at;
    },
  };
}

export function seedRecord(record: FakeRecord, docs: Record<string, unknown>): string {
  return record.landFromAnotherMachine(Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })));
}

export function docOf(record: FakeRecord, path: string): unknown {
  const text = record.filesAt(record.tip).get(path);
  return text === undefined ? undefined : parseDoc(text);
}

export function recordPhaseOf(record: FakeRecord, spec: string, phase: string): unknown {
  return docOf(record, phaseDocPath(spec, phase));
}

export function commitLog(record: FakeRecord): string[] {
  const messages: string[] = [];
  for (let sha = record.tip; sha !== undefined; sha = record.commits.get(sha)?.parent) messages.push(record.commits.get(sha)?.message ?? "");
  return messages;
}
