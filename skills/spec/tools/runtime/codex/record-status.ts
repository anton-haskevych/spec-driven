import { localGit } from "../../core/local-git";
import { lstatSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ago } from "../../board/cells";
import { claimOriginKey } from "../../claims/managed-store";
import { checkoutPaths, gitAt, stateDirIn, type Git } from "../../core/git";
import { systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../sessions";
import { loadSettings } from "../../playbook/settings";
import { readRecordSnapshot } from "../../record/view";
import { recordReading } from "../../record/shared-record";
import { waitingHere } from "../../record/changes-here";
import type { UnsentChange } from "../../record/unsent";
import { directRecordTip, gitRecordPort } from "../../record/ref";
import { sessionLabel } from "../../sessions/label";
import { sameActor, type SessionActor } from "../../sessions/session-doc";
import { resolveIdentity } from "../resolve-identity";
import { captureRestartCodex } from "./active-capture";
import { pageSummary } from "./page-summary";
import { inspectCandidate } from "../package/candidate";
import type { CodexInstallationReader } from "./installation";

const unavailable = { ok: false, reason: "Cannot verify the current Codex reader or local board state." } as const;
const local = localGit(systemRunner);

function originOf(git: Git) {
  const names = git.out(["remote"]);
  if (!names.ok) return "unverified";
  if (!names.value.split("\n").includes("origin")) return "missing";
  const key = claimOriginKey(git);
  return key.ok && key.value ? "configured" : "unverified";
}

export function describeWaiting({ id, command, actor: by, problem, held }: UnsentChange, actor: SessionActor) {
  const owner = by && by.ref.source.runtime + "/" + by.ref.source.key + " · " + sessionLabel(undefined, by.ref.id) + " on " + by.host;
  return { n: id, owner: owner ?? null, mine: !!by && sameActor(by, actor), command, status: held ? "waits" : "unsent", ...(problem !== undefined && { reason: problem }) };
}

function snapshot(cwd: string, actor: SessionActor, now: Date, git: Git) {
  const paths = checkoutPaths(git);
  if (!paths || realpathSync(paths.top) !== cwd || realpathSync(paths.common) !== paths.common) return;
  const { common } = paths;
  const state = lstatSync(stateDirIn(common), { throwIfNoEntry: false });
  if (state && !state.isDirectory()) return;
  const origin = originOf(git);
  const tracked = directRecordTip(git);
  const object = tracked?.kind === "at" && git.out(["cat-file", "-t", tracked.sha]);
  const tip = object && object.ok && object.value === "commit" && tracked?.kind === "at" ? tracked.sha : undefined;
  const mirror = recordReading(git, now);
  const waiting = waitingHere(git);
  const queue = waiting.ok ? waiting.value.map((change) => describeWaiting(change, actor)) : undefined;
  const lines = [
    "Local record status. Current publication on origin was not checked.",
    ...(origin === "missing" ? ["No origin configured. Verify the intended repository before sending anything."]
      : origin === "unverified" ? ["Origin could not be verified."] : []),
    tip ? "Last local board tip " + tip + "." : tracked?.kind === "absent" ? "No board tip fetched yet." : "Local board tip unavailable.",
    mirror ? "Board " + mirror.tip + " read " + ago(new Date(now.getTime() - mirror.ageMs), now) + " ago." : "No session here has read the board yet.",
    !queue ? "Unsent changes can't be read. Retry later."
      : queue.length ? queue.length + (queue.length === 1 ? " change is" : " changes are") + " not sent yet. They leave by themselves."
        : "Everything is sent.",
    ...(queue ?? []).map(({ n, owner, command, status, reason }) =>
      "#" + n + " · " + (owner ?? "owner unknown") + " · " + command + " " + status + "." + (reason === undefined ? "" : " " + JSON.stringify(reason))),
  ];
  return { common, report: { kind: "record-status", live: false, origin, tip: tip ?? null,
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
