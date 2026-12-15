import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ago } from "../../board/cells";
import { MANAGED_SOURCE, readManagedSource } from "../../cards/intents";
import { claimOriginKey } from "../../claims/managed-store";
import { validClaimSha } from "../../claims/remote-documents";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { INTENT_PLANNERS } from "../../plan/intents";
import { readFieldIntent } from "../../plan/ops/field";
import { loadSettings } from "../../playbook/settings";
import { readRecordSnapshot } from "../../record/view";
import { readRecordCopy, recordCopyRoot, RECORD_COPY_SUFFIX } from "../../record/mirror";
import { listOutbox, outboxDir, refusedFor, UNREADABLE, type OutboxEntry } from "../../record/outbox";
import { directRecordTip, gitRecordPort } from "../../record/ref";
import { reconcileAttempt } from "../../record/replay";
import { sessionLabel } from "../../sessions/label";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../../sessions/own";
import { sameActor, type SessionActor } from "../../sessions/session-doc";
import { resolveIdentity } from "../resolve-identity";
import { captureRestartCodex } from "./active-capture";
import { pageSummary } from "./page-summary";
import { inspectCandidate } from "./candidate";
import type { CodexInstallationReader } from "./installation";
import { keepPublishedCommand, validFieldRequest } from "./field-request-target";
import { readEntry } from "./managed-entry-intent";

const unavailable = { ok: false, reason: "Cannot verify the current Codex reader or local board state. Keep queued work intact." } as const;
const local: Runner = { run(argv, options) {
  return systemRunner.run(argv, { ...options, env: { ...options?.env, GIT_OPTIONAL_LOCKS: "0",
    GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } });
} };

function queueAt(common: string) {
  const dir = outboxDir(common);
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (!folder) return [];
  if (!folder.isDirectory()) return;
  const files = readdirSync(dir, { withFileTypes: true });
  if (files.some(f => !f.isFile() || !/^[1-9]\d*\.json$/.test(f.name) || lstatSync(join(dir, f.name)).nlink !== 1)) return;
  const entries = listOutbox(dir, [LOCAL_CODEX, CLAUDE_CODE_SOURCE]);
  if (entries.length === files.length) return entries;
}

export function pendingRecordCount(common: string): number | null {
  try {
    const state = lstatSync(stateDirIn(common), { throwIfNoEntry: false });
    if (state && !state.isDirectory()) return null;
    return queueAt(common)?.length ?? null;
  } catch { return null; }
}

function copyAt(common: string, now: Date) {
  const dir = recordCopyRoot(common);
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory() || readdirSync(dir, { withFileTypes: true }).some(entry =>
    entry.name.endsWith(RECORD_COPY_SUFFIX) && (!entry.isDirectory() || !validClaimSha(entry.name.slice(0, -RECORD_COPY_SUFFIX.length))))) return;
  const copy = readRecordCopy(common, now);
  if (copy) return { tip: copy.tip, ageMs: copy.ageMs };
}

function originOf(git: Git, common: string) {
  const names = git.out(["remote"]);
  if (!names.ok) return "unverified";
  if (!names.value.split("\n").includes("origin")) return "missing";
  const key = claimOriginKey(git);
  if (!key.ok || !key.value) return "unverified";
  const file = stateDirIn(common, "writer-floor.json");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return "configured";
  if (!stat.isFile() || stat.nlink !== 1) return "unverified";
  const floor = parseJson(readEntry(file) ?? "");
  return isRecord(floor) && floor.schemaVersion === 1 && floor.originKey === key.value ? "configured" : "unverified";
}

type Origin = ReturnType<typeof originOf>;
type Publication = "unverified" | "in-local-tip" | "not-in-local-tip" | "no-attempt";

function publication(git: Git, entry: OutboxEntry, tip: string | undefined): Publication {
  if (!entry.attempt) return "no-attempt";
  const port = gitRecordPort(git);
  if (!port || !tip) return "unverified";
  const seen = reconcileAttempt(port, { kind: "at", sha: tip }, entry, entry.attempt);
  return !seen ? "not-in-local-tip" : "unchanged" in seen ? "in-local-tip" : "unverified";
}

export function describeQueued(entry: OutboxEntry, actor: SessionActor, state: {
  origin: Origin; publication: Publication; count: number;
}) {
  const { origin, publication, count } = state;
  const preserve = "Keep this entry and verify the original editor and board before retrying.";
  const blocked = { n: entry.n, owner: null, mine: false, status: "blocked", next: preserve };
  if (entry.blocked || !entry.session || !terminalWord(entry.session)) return blocked;
  const ref = entry.actor?.ref ?? legacyClaudeRef(entry.session);
  const owner = ref.source.runtime + "/" + ref.source.key + " · " + sessionLabel(undefined, ref.id)
    + (entry.actor ? " on " + entry.actor.host : " (legacy)");
  if (!entry.actor || !sameActor(entry.actor, actor)) return {
    n: entry.n, owner, mine: false, status: "other", next: "Leave this change for its original session.",
  };
  if (!Object.hasOwn(INTENT_PLANNERS, entry.command)
    || INTENT_PLANNERS[entry.command]?.(entry.args, true, entry.actor) === UNREADABLE) return blocked;
  const refused = refusedFor([entry], actor)[0];
  const field = entry.command === "field" && readFieldIntent(entry.args);
  const source = entry.command === MANAGED_SOURCE && readManagedSource(entry.args);
  const result = { n: entry.n, owner, mine: true, command: entry.command, publication,
    ...(field && { field: field.key, spec: field.spec }),
    ...(source && { card: source.source.card }),
    status: refused ? "refused" : "queued", ...(refused && { reason: refused.refused }) };
  if (origin !== "configured" || publication === "unverified") return { ...result, next: preserve };
  if (source && source.expectedTip && entry.attempt && !refused && source.source.role !== "origin"
    && (count === 1 || publication === "in-local-tip")) return {
    ...result, next: "Review record sync to verify the source and its publication. Do not submit the source again.",
  };
  if (publication === "in-local-tip") return { ...result,
    next: "This attempt appears in the last local board tip. Verify it on origin before reconciling. Do not resend it." };
  if (field && entry.attempt && field.expected !== undefined) {
    const { expected, ...intent } = field;
    if (validFieldRequest({ action: "field", intent })) {
      if (refused?.refused && (field.key === "owner" || (field.key === "focus" && field.focus === "move")))
        return { ...result, next: "Review " + keepPublishedCommand(field.spec, field.key) + " before deciding whether to discard this local change." };
      if (!refused && count === 1)
        return { ...result, next: "Use record sync when connected to reconcile this pending change." };
    }
  }
  return { ...result, next: preserve };
}

function snapshot(cwd: string, actor: SessionActor, now: Date, git: Git) {
  const top = git.out(["rev-parse", "--show-toplevel"]);
  const common = gitCommonDir(git);
  if (!top.ok || realpathSync(top.value) !== cwd || !common.ok || realpathSync(common.value) !== common.value) return;
  const state = lstatSync(stateDirIn(common.value), { throwIfNoEntry: false });
  if (state && !state.isDirectory()) return;
  const origin = originOf(git, common.value);
  const tracked = directRecordTip(git);
  const object = tracked?.kind === "at" && git.out(["cat-file", "-t", tracked.sha]);
  const tip = object && object.ok && object.value === "commit" && tracked?.kind === "at" ? tracked.sha : undefined;
  const mirror = copyAt(common.value, now);
  const entries = queueAt(common.value);
  const queue = entries?.map(entry => describeQueued(entry, actor, { origin, count: entries.length,
    publication: origin === "configured" && entry.actor && !entry.blocked && sameActor(actor, entry.actor)
      ? publication(git, entry, tip) : "unverified" }));
  const lines = [
    "Local record status. Current publication on origin was not checked.",
    ...(origin === "missing" ? ["No origin configured. Verify the intended repository before sending anything."]
      : origin === "unverified" ? ["Origin could not be verified. Keep the queue intact."] : []),
    tip ? "Last local board tip " + tip + "." : tracked?.kind === "absent" ? "No board tip fetched yet." : "Local board tip unavailable.",
    mirror ? "Local copy " + mirror.tip + " from " + ago(new Date(now.getTime() - mirror.ageMs), now) + " ago." : "No verified local copy.",
    !queue ? "Queue unavailable or busy. Keep all entries and retry status later."
      : queue.length ? "Local queue contains " + queue.length + " pending " + (queue.length === 1 ? "entry." : "entries.")
        : "Nothing queued locally.",
    ...(queue ?? []).map(row => {
      const state = "command" in row ? row.command + " " + row.status : row.status === "other" ? "pending" : "unverified";
      const detail = "reason" in row && row.reason ? " " + JSON.stringify(row.reason) : "";
      const evidence = "publication" in row ? {
        "no-attempt": " No send attempt recorded.",
        "not-in-local-tip": " The last local tip has no matching receipt. Publication is uncertain.",
        "in-local-tip": "",
        unverified: " Publication is unverified.",
      }[row.publication] : "";
      return "#" + row.n + " · " + (row.owner ?? "owner unknown") + " · " + state + "." + detail + evidence + " " + row.next;
    }),
  ];
  return { common: common.value, entries, report: { kind: "record-status", live: false, origin, tip: tip ?? null,
    mirror: mirror ?? null, pending: queue?.length ?? null, queue: queue ?? null, lines } };
}

export async function nativeRecordReader(command: string, catalog?: CodexInstallationReader) {
  try {
    const cwd = realpathSync(process.cwd());
    const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
    const root = join(import.meta.dir, "../../../../..");
    const assets = inspectCandidate(root);
    if (!own.ok || !assets.ok) return;
    const selected = await captureRestartCodex({ cwd, expectedOwn: own.value, revision: assets.value.revision }, "question", catalog);
    if (!selected.ok || selected.value.executionPath !== join(root, "skills/spec/SKILL.md")
      || !selected.value.matchesRequest(command)) return;
    return inspectLocalRecord(cwd, {
      actor: { ref: own.value, host: hostname() }, now: new Date(),
      refresh: async () => (await selected.value.refresh()).ok,
    }, local);
  } catch { return; }
}

export function inspectLocalRecord(cwd: string, reader: { actor: SessionActor; now: Date; refresh(): Promise<boolean> }, runner: Runner) {
  const { actor, now } = reader;
  const git = gitAt(cwd, runner);
  const origin = claimOriginKey(git);
  const first = snapshot(cwd, actor, now, git);
  if (!first) return;
  const current = async () => await reader.refresh() && isDeepStrictEqual(first, snapshot(cwd, actor, now, git))
    && isDeepStrictEqual(origin, claimOriginKey(git));
  return { cwd, own: actor.ref, git, report: first.report, now, current };
}

export async function runRecordStatus(argv: readonly string[], catalog?: CodexInstallationReader) {
  try {
    if (!isDeepStrictEqual(argv, ["record", "status"])) return unavailable;
    const reader = await nativeRecordReader("record status", catalog);
    if (!reader || !await reader.current()) return unavailable;
    return { ok: true, value: reader.report } as const;
  } catch { return unavailable; }
}

export async function runPageSummary(argv: readonly string[], catalog?: CodexInstallationReader) {
  const missing = { ok: false, reason: "Cannot verify the local board snapshot. Check record status in this checkout." } as const;
  try {
    if (!isDeepStrictEqual(argv, ["page", "summary"])) return missing;
    const reader = await nativeRecordReader("page summary", catalog);
    if (!reader || !loadSettings(reader.cwd, local).board.record) return missing;
    const { git, report } = reader;
    const origin = claimOriginKey(git);
    if (!origin.ok || report.origin !== "configured" || !report.tip) return missing;
    const port = gitRecordPort(git);
    if (!port) return missing;
    const loaded = readRecordSnapshot(port, report.tip);
    if (!loaded.ok) return missing;
    const summary = pageSummary(loaded.value, report.pending);
    if (!summary || !await reader.current() || !isDeepStrictEqual(origin, claimOriginKey(git))
      || !loadSettings(reader.cwd, local).board.record) return missing;
    return { ok: true, value: summary } as const;
  } catch { return missing; }
}

if (import.meta.main) {
  const argv = Bun.argv.slice(2);
  const result = argv[0] === "page" ? await runPageSummary(argv) : await runRecordStatus(argv);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
