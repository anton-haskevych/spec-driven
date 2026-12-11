import { expect, test } from "bun:test";
import { decodeRemoteClaimDocument } from "../claims/remote-documents";
import { claim } from "./factories";
import { claimDocument, claudeSource, codexSource } from "./runtime-claim-factories";

const holder = { user: "Anton", host: "laptop" };
const sha = "a".repeat(40);
const record = { ...claimDocument().record, holder };
const text = (value: unknown = record) => JSON.stringify(value);

test("qualified remote decoding retains raw extensions, exact holder, SHA and takeover ref", () => {
  const original = { ...record, extra: { keep: [1, 2] }, holder: { ...holder, region: "west" },
    ref: { source: { ...codexSource, extra: true }, id: "same", generation: 3 },
    takenFrom: { source: claudeSource, id: "previous", extra: "keep" } };
  const result = decodeRemoteClaimDocument(`${text(original)}\n\n`, sha);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(result.value).toMatchObject({ sha, holder, document: {
    record: original, claim: { ref: { source: codexSource, id: "same" }, takenFrom: { source: claudeSource, id: "previous" } },
  } });
});

test("legacy remote records require an explicit binding for their own holder", () => {
  const legacy = { ...claim({ sessionId: "same", takenFrom: "previous" }), holder };
  expect(decodeRemoteClaimDocument(text(legacy), sha).ok).toBe(false);
  const seen: unknown[] = [];
  const result = decodeRemoteClaimDocument(text(legacy), sha, (remoteHolder) => {
    seen.push(remoteHolder);
    return remoteHolder.host === holder.host && remoteHolder.user === holder.user ? claudeSource : undefined;
  });
  expect(seen).toEqual([holder]);
  expect(result.ok && result.value.document.claim.ref).toEqual({ source: claudeSource, id: "same" });
  expect(result.ok && result.value.document.claim.takenFrom).toEqual({ source: claudeSource, id: "previous" });
  expect(result.ok && result.value.document.record).toEqual(legacy);
  expect(decodeRemoteClaimDocument(text({ ...legacy, holder: { ...holder, host: "desktop" } }), sha,
    (remoteHolder) => remoteHolder.host === holder.host ? claudeSource : undefined).ok).toBe(false);
});

test("qualified refs retain their source regardless of the legacy binding", () => {
  const result = decodeRemoteClaimDocument(text(), sha, () => claudeSource);
  expect(result.ok && result.value.document.claim.ref.source).toEqual(codexSource);
});

test("remote payloads refuse missing holder, invalid SHA and unsupported claim evidence", () => {
  for (const value of [null, [], {}, { ...record, holder: undefined }, { ...record, holder: { user: "", host: "x" } },
    { ...record, holder: { user: "Anton", host: " laptop" } }, { ...record, holder: { user: "Anton", host: 1 } }, { ...record, schemaVersion: 2 },
    { ...record, ref: { source: { runtime: "other", key: "x" }, id: "same" } },
    { ...record, sessionId: "conflict" }, { ...record, takenFrom: "previous" }, { ...record, version: 1 }]) {
    expect(decodeRemoteClaimDocument(text(value), sha).ok).toBe(false);
  }
  expect(decodeRemoteClaimDocument("{partial", sha).ok).toBe(false);
  for (const oid of ["", " ", "0".repeat(40), "not-an-oid", `${sha} extra`]) expect(decodeRemoteClaimDocument(text(), oid).ok).toBe(false);
});
