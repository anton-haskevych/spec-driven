import { expect, test } from "bun:test";
import { decodeOriginClaimListing, readOriginClaims, readRemoteClaimDocuments, type RemoteClaimListing } from "../claims/remote-read";
import { claimRef } from "../claims/remote-payload";
import { claim } from "./factories";
import { claimDocument, claudeSource } from "./runtime-claim-factories";

const holder = { user: "Anton", host: "desktop" };
const raw = { ...claimDocument().record, holder: { ...holder, extra: true } };
const sha = "a".repeat(40);
const row = (record: Readonly<Record<string, unknown>> = raw, ref = claimRef("alpha", "1")) => `${ref}\0${sha}\0${JSON.stringify(record)}\0\n`;
const evidence = (listing = row(), remote = "origin"): RemoteClaimListing => ({ remote, listing });

test("origin ref evidence retains original payload, holder and exact SHA", () => {
  const result = decodeOriginClaimListing(evidence(), () => undefined);
  expect(result.ok && result.value[0]).toMatchObject({ sha, holder, document: { record: raw } });
  expect(decodeOriginClaimListing(evidence(""), () => undefined)).toEqual({ ok: true, value: [] });
});

test("another origin or a payload/ref target mismatch refuses before ownership arbitration", () => {
  for (const item of [evidence(row(), "upstream"), evidence("", ""),
    evidence(row(raw, claimRef("beta", "1"))), evidence(row(raw, claimRef("alpha", "2"))),
    evidence(row(raw, "refs/spec-claims-remote/alpha/1")), evidence(row(raw, "refs/heads/main")),
    evidence(row({ ...raw, spec: "alpha/nested" }, claimRef("alpha/nested", "1")))]) {
    expect(decodeOriginClaimListing(item, () => undefined).ok).toBe(false);
  }
});

test("missing refnames, incomplete framing and unknown payloads never become empty evidence", () => {
  for (const listing of [`${sha}\0${JSON.stringify(raw)}\0\n`, row().slice(0, -2), row() + "dangling",
    `\0${sha}\0${JSON.stringify(raw)}\0`, row() + row(), row({ ...raw, schemaVersion: 7 }),
    `${claimRef("alpha", "1")}\0invalid-sha\0${JSON.stringify(raw)}\0`, "\0\0\0"]) {
    expect(decodeOriginClaimListing(evidence(listing), () => undefined).ok).toBe(false);
  }
});

test("remote legacy binding belongs to each returned holder", () => {
  const legacy = { ...claim(), holder };
  const listing = `${claimRef(legacy.spec, legacy.phase)}\0${sha}\0${JSON.stringify(legacy)}\0`;
  expect(decodeOriginClaimListing(evidence(listing), () => undefined).ok).toBe(false);
  const result = decodeOriginClaimListing(evidence(listing), (owner) => owner.host === "desktop" ? claudeSource : undefined);
  expect(result.ok && result.value[0]?.document.claim.ref.source).toEqual(claudeSource);
  expect(result.ok && result.value[0]?.document.record).toEqual(legacy);
});

test("fallible remote reader receives an explicit origin request once; exceptions also refuse", async () => {
  const requests: unknown[] = [];
  const result = await readRemoteClaimDocuments("/project", { legacySource: () => undefined, read: async (request) => {
    requests.push(request);
    return { ok: true, value: evidence() };
  } });
  expect(requests).toEqual([{ projectDir: "/project", remote: "origin", refs: "refs/spec-claims" }]);
  expect(result.ok && result.value[0]?.document.record).toEqual(raw);
  const failed = { ok: false as const, reason: "origin unreachable" };
  expect(await readRemoteClaimDocuments("/project", { legacySource: () => undefined, read: async () => failed })).toBe(failed);
  const thrown = await readRemoteClaimDocuments("/project", { legacySource: () => undefined, read: async () => {
    throw new Error("fixture transport failure");
  } });
  expect(thrown).toEqual({ ok: false, reason: "remote claim read failed: fixture transport failure" });
});

test("a missing commit, malformed size, incomplete batch or extra bytes refuses the observation", async () => {
  const message = "tree placeholder\n\n" + JSON.stringify(raw);
  const batch = (size: string | number) => `${sha} commit ${size}\n${message}\n`;
  const valid = batch(Buffer.byteLength(message));
  for (const stdout of [valid + "extra", valid.slice(0, -1), valid.replace(sha, "a".repeat(39)), valid.replace("commit", "blob"),
    batch(-1), batch("NaN"), batch("1e3"), batch(`+${message.length}`), batch(`${message.length} extra`), batch("9".repeat(17))]) {
    const read = readOriginClaims({ run(argv) {
      const result = argv.includes("ls-remote") ? `${sha}\t${claimRef("alpha", "1")}\n` : argv.includes("cat-file") ? stdout : "";
      return { code: 0, stdout: result, stderr: "" };
    } });
    const result = await readRemoteClaimDocuments("/project", { legacySource: () => undefined, read });
    expect(result.ok).toBe(false);
  }
});

test("each holder receives its own legacy source, and one unsupported row invalidates the whole observation", () => {
  const laptop = { user: "Anton", host: "laptop" };
  const home = { runtime: "claude", key: "laptop-home" } as const;
  const listing = row({ ...claim({ phase: "1" }), holder }) + row({ ...claim({ phase: "2" }), holder: laptop }, claimRef("alpha", "2"));
  const result = decodeOriginClaimListing(evidence(listing), (owner) => owner.host === holder.host ? claudeSource : home);
  expect(result.ok && result.value.map(({ document }) => document.claim.ref.source)).toEqual([claudeSource, home]);
  const invalid = row({ ...raw, phase: "2", schemaVersion: 99 }, claimRef("alpha", "2"));
  const failed = decodeOriginClaimListing(evidence(row() + invalid), () => undefined);
  expect(!failed.ok && failed.reason).toContain(sha);
});
