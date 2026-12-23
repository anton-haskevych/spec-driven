import type { Tip } from "../core/land-on-ref";
import type { Result } from "../core/result";
import { phaseDocPath } from "../plan/kinds";
import { blobVersion, parseDoc, serializeDoc } from "../record/document";
import type { RecordHistory } from "../record/confirmed";
import type { RecordCommit } from "../record/event-rules";
import type { RecordReadPort } from "../record/read";
import type { RecordPort } from "../record/ref";
import { viewOfTexts, type RecordView } from "../record/view";
import { fakeRef, type FakeRef } from "./fake-ref";

export { viewOfTexts };

export function viewOf(docs: Record<string, unknown>, tip: Tip = { kind: "at", sha: "t1" }): RecordView {
  return viewOfTexts(new Map(Object.entries(docs).map(([path, doc]) => [path, serializeDoc(doc)])), tip);
}

export type FakeRecord = FakeRef & RecordPort & { fetchedAt: Date | undefined };

// The in-memory record every later phase's tests use, held to the same contract as gitRecordPort
// (record-port-contract.ts): git's lease rules plus offline, busy and failed-fetch switches; absent by default.
export function fakeRecord(): FakeRecord {
  const ref = fakeRef();
  const blobs = () => new Map([...ref.commits.values()].flatMap((commit) => [...commit.files.values()].map((text) => [blobVersion(text), text] as const)));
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
    return { person: "anton", subject: message.split("\n")[0] ?? "", paths, ...(marker && { marker }) };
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
  };
}

// Linked to the record as git links a clone's ports: one tracking ref, one fetched stamp.
export function fakeRecordReadPort(record: FakeRecord): RecordReadPort {
  return {
    fetchTip: () => record.fetchTip(),
    // As right after a round, which is what a command begins with.
    shared() {
      const tip = record.fetchTip();
      if ("reason" in tip) return { readAt: 0, problem: tip.reason };
      return { readAt: Infinity, view: viewOfTexts(tip.kind === "at" ? record.filesAt(tip.sha) : new Map(), tip) };
    },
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
