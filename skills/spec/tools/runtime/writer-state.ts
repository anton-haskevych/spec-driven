import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, sep } from "node:path";
import { originClaimListing } from "../claims/origin-claims";
import { readClaimDocuments } from "../claims/read-documents";
import { validClaimSha } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { decodeOriginClaimListing } from "../claims/remote-read";
import type { Git } from "../core/git";
import { sectionLines } from "../core/markdown-sections";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { isDeepStrictEqual } from "node:util";
import { reservationDocument } from "../crew/reservations-document";
import type { WorkerHandle } from "../crew/worker-ownership";
import { parseRunFile } from "../crew/run-state";
import { isPlainObject } from "../record/document";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { OUTBOX_LOCK } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot, recordLayout, type RecordView } from "../record/view";
import { CLAUDE_CODE_SOURCE, readSessionDoc, sessionDocPath, SESSIONS_FOLDER } from "../sessions/session-doc";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { sameSession, sameSource, sessionKey, sourceKey } from "./identity";
import type { ClaudeSource, SessionRef, SessionSnapshot, SourceRef } from "./sessions";

function entries(dir: string, lock?: string): string[] {
  const state = lstatSync(dir, { throwIfNoEntry: false });
  if (!state) return [];
  if (!state.isDirectory()) throw Error("unsafe state directory");
  return readdirSync(dir, { withFileTypes: true }).map((entry) => {
    if (entry.name === lock ? !entry.isDirectory() : !entry.isFile()) throw Error("unresolved or unsafe state");
    return entry.name;
  });
}

export function finishedCrew(dir: string, file: string): boolean {
  if (!/^run(?:-.+)?\.md$/.test(file)) return false;
  const text = readFileSync(join(dir, file), "utf8");
  return parseRunFile(text).state === "finished" && text.split("\n").filter((line) => line.trim() === "## Launched").length === 1
    && !sectionLines(text, "Launched").length;
}

// Receipts can outlive a PID. Keep pending, interrupted and unknown work for explicit reconciliation.
export interface CrewWriter {
  handle: WorkerHandle;
  runFile: string;
  current(): boolean;
}

function ownedJob(dir: string, names: string[], writer: CrewWriter) {
  const { handle, runFile } = writer;
  const { reservation } = handle;
  if (reservation.target.kind !== "execute" || names.length !== 2 || !names.includes(runFile)
    || !names.includes("reservations.json") || !/^run(?:-.+)?\.md$/.test(runFile)) return false;
  const run = parseRunFile(readFileSync(join(dir, runFile), "utf8"));
  const rows = reservationDocument(readFileSync(join(dir, "reservations.json"), "utf8"), reservation.repository);
  return run.state === "running" && !run.launched.length && run.runner === reservation.user
    && (!run.spec || run.spec === reservation.target.spec) && writer.current()
    && isDeepStrictEqual(rows, [{ state: "owned", handle }]);
}

export function writerJobRefusal(dir: string, mode: "activate" | "rollback" | "verify", writer?: CrewWriter): string | undefined {
  if (mode !== "verify" && entries(join(dir, "interactive")).length) return "unresolved interactive dispatch";
  const queued = entries(join(dir, "outbox"), OUTBOX_LOCK);
  if (queued.some((name) => mode !== "verify" || (name !== OUTBOX_LOCK && !/^\d+\.json$/.test(name)))) return "unresolved outbox work";
  for (const [folder, logs] of [["prune", ["last.txt", "last.log"]], ["page", ["server.log"]]] as const) {
    const allowed = new Set<string>(logs);
    if (entries(join(dir, folder)).some((name) => !allowed.has(name))) return "unresolved " + folder + " work";
  }
  const crew = join(dir, "crew");
  const names = entries(crew);
  if (writer && mode === "verify") {
    if (ownedJob(crew, names, writer)) return;
    return "unverified crew assignment";
  }
  if (names.some((name) => !finishedCrew(crew, name))) return "unresolved crew work";
}

interface Transition {
  projectDir: string;
  sources: readonly SourceRef[];
  own: SessionRef;
  snapshot: SessionSnapshot;
  rollback: boolean;
  drained?: true;
}

export function writerSessionRefusal(git: Git, transition: Transition): string | undefined {
  const { projectDir, sources, snapshot: { coverage, sessions }, own, rollback } = transition;
  const known = new Set(sources.map(sourceKey));
  if (coverage.length !== known.size || new Set(coverage.map((c) => sourceKey(c.source))).size !== known.size
    || coverage.some((c) => c.state !== "complete" || !known.has(sourceKey(c.source)))
    || sessions.some((s) => !known.has(sourceKey(s.ref.source)) || !s.ref.id)
    || new Set(sessions.map((s) => sessionKey(s.ref))).size !== sessions.length) return "complete writer coverage required";
  const workspaces = loadProtectedWorkspaces(git);
  if (!workspaces.ok) return workspaces.reason;
  const current = realpathSync.native(projectDir);
  if (!workspaces.value.some((tree) => tree.path === current)) return "initiating checkout unavailable";
  let observed = false;
  for (const { ref, cwd } of sessions) {
    if (!isAbsolute(cwd)) return "unknown session directory";
    const path = realpathSync.native(cwd);
    if (sameSession(ref, own)) observed = path === current;
    else if (rollback && workspaces.value.some((tree) => path === tree.path || path.startsWith(tree.path + sep))) {
      return "drain project sessions before rollback";
    }
  }
  if (!observed) return "initiating session missing or moved";
}

function legacySource({ sources }: Transition) {
  return sources.find((s): s is ClaudeSource => s.runtime === "claude");
}

const BOARD_UNKNOWN = { ok: false, reason: "cannot verify board registrations on origin; preserve the writer contract" } as const;

export function readAdvertisedBoard(git: Git, tip: string): Result<RecordView> {
  const fetched = git.run(["--no-replace-objects", "fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune",
    "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin", tip], NETWORK);
  if (fetched.code !== 0) return BOARD_UNKNOWN;
  const type = git.out(["--no-replace-objects", "cat-file", "-t", tip]);
  if (!type.ok || type.value !== "commit") return BOARD_UNKNOWN;
  const tree = git.run(["--no-replace-objects", "ls-tree", "-r", "-z", "--full-tree", tip, "--", META_PATH, "sessions"]);
  const entries = tree.stdout.split("\0");
  if (tree.code !== 0 || tree.stderr || entries.pop() !== "") return BOARD_UNKNOWN;
  const versions = new Map<string, string>();
  for (const entry of entries) {
    const [, id, path] = /^100644 blob ([a-f0-9]+)\t([^\t\r\n]+)$/.exec(entry) ?? [];
    if (!id || !validClaimSha(id) || !path || versions.has(path)
      || (path !== META_PATH && !path.startsWith(SESSIONS_FOLDER))) return BOARD_UNKNOWN;
    versions.set(path, id);
  }
  const port = gitRecordPort({ ...git, run: (args, opts) => git.run(["--no-replace-objects", ...args], opts) });
  if (!port) return BOARD_UNKNOWN;
  return readRecordSnapshot({ blobIdsByPath: () => ({ ok: true, value: versions }), readBlobs: port.readBlobs }, tip);
}

function checkRegistrations(view: RecordView, drained?: true): Result<true> {
  const layout = recordLayout(view);
  if (layout === undefined ? view.version(META_PATH) !== undefined : layout > RECORD_LAYOUT) return BOARD_UNKNOWN;
  for (const path of view.paths()) {
    if (path === META_PATH) continue;
    if (drained) return { ok: false, reason: "board registrations remain on origin" };
    const raw = view.doc(path);
    if (!isPlainObject(raw) || "schemaVersion" in raw || "version" in raw) return BOARD_UNKNOWN;
    const doc = readSessionDoc(raw).doc;
    if (!doc || sessionDocPath(doc.ref) !== path) return BOARD_UNKNOWN;
    if (!sameSource(doc.ref.source, CLAUDE_CODE_SOURCE)) return { ok: false, reason: "qualified board registrations remain on origin" };
  }
  return { ok: true, value: true };
}

export function writerOriginEvidence(git: Git, transition: Transition): Result<string[]> {
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!listing.ok) return listing;
  const claims = decodeOriginClaimListing(listing.value, () => legacySource(transition));
  if (!claims.ok) return claims;
  if (transition.drained && claims.value.length) return { ok: false, reason: "claims remain on origin" };
  if (!transition.rollback) return { ok: true, value: [] };
  if (claims.value.some(({ document }) => Object.hasOwn(document.record, "schemaVersion"))) {
    return { ok: false, reason: "qualified origin claims remain" };
  }
  const expected = claims.value.map(({ document: { claim }, sha }) => sha + "\t" + claimRef(claim.spec, claim.phase));
  const board = git.run(["ls-remote", "--refs", "origin", RECORD_REF], NETWORK);
  if (board.code !== 0 || board.stderr) return BOARD_UNKNOWN;
  if (board.stdout) {
    const tip = board.stdout.split("\t")[0];
    if (!tip || !validClaimSha(tip) || board.stdout !== tip + "\t" + RECORD_REF + "\n") return BOARD_UNKNOWN;
    const read = readAdvertisedBoard(git, tip);
    if (!read.ok) return read;
    const checked = checkRegistrations(read.value, transition.drained);
    if (!checked.ok) return checked;
    expected.push(tip + "\t" + RECORD_REF);
  }
  return { ok: true, value: expected };
}

export function unchangedWriterOrigin(git: Git, expected: readonly string[]): boolean {
  const listed = git.run(["ls-remote", "--refs", "origin", CLAIM_REFS + "/*", RECORD_REF], NETWORK);
  const rows = listed.stdout.split("\n");
  if (listed.code !== 0 || listed.stderr || rows.pop() !== "" || rows.length !== expected.length) return false;
  rows.sort();
  return expected.toSorted().every((row, index) => row === rows[index]);
}

export function writerClaimRefusal(dir: string, transition: Transition, originKey?: string): string | undefined {
  const { sources, rollback } = transition;
  const folder = join(dir, "claims");
  const files = entries(folder);
  if (transition.drained && files.length) return "local claims remain";
  if (files.some((name) => !name.endsWith(".json"))) return "unresolved claim operation";
  const read = readClaimDocuments(folder, legacySource(transition));
  if (!read.ok) return read.reason;
  if (read.value.length !== files.length) return "claim evidence changed";
  const known = new Set(sources.map(sourceKey));
  for (const { claim, record } of read.value) {
    if (!known.has(sourceKey(claim.ref.source))) return "unknown local claim source";
    if (record.originClaimSha !== undefined && (!originKey || record.originKey !== originKey)) return "claim origin changed";
    if (rollback && Object.hasOwn(record, "schemaVersion")) return "qualified local claims remain";
  }
}
