import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import type { Holder } from "../../claims/remote-payload";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { sameSession } from "../identity";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import { nativeRoot, codexSession } from "./decode";
import { entryMarker, previousTurn, receiptKey, syncKey, turnToken } from "./entry-success";
export { previousTurn } from "./entry-success";
import type { RestartCatalogs } from "./installed-restart";
import { installedSelection, installedWriterHost, type InstalledSelection } from "./installed-selection";
import { managedReaders } from "./managed";
import { entryFile, readEntry } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";
import { installedPair } from "./ownership-entry";
import type { RetryPermit } from "./pre-send-recovery";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import { runSharedCycle, type SharedCycleRequest } from "./shared-cycle";
import { runSharedHandoff, type SharedHandoffRequest } from "./shared-handoff";
import type { FileHistory } from "./shared-handoff-scope";
import type { WriterPair, WriterPairPort } from "./writer-pair";

type Step<T> = T extends unknown ? Omit<T, "runtime" | "claudeRoot" | "codexRoot"> & { executionPath: string } : never;
export type InstalledCycleRequest = Step<SharedCycleRequest | SharedHandoffRequest>;
type Selection = WriterPair & { selectionId: string };
type Actor = { holder: Holder; common: string };
type Scope = Actor & { selection: Selection; request: InstalledCycleRequest; priorTurn?: string };
type Consent = { scope: Scope; turn: string; restarted: boolean; approved: boolean; completed?: string };
export interface InstalledCyclePort {
  read: InstalledSelection["read"];
  catalogs?: RestartCatalogs;
  // Trusted host evidence. Claude's init UUID identifies a load, not an individual conversation turn.
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<Consent>>;
}

interface Deps {
  runner: Runner;
  select: typeof installedSelection;
  native?: typeof managedReaders;
  host?(...args: Parameters<typeof installedWriterHost>): WriterPairPort["readHost"];
  actor(pair: WriterPair): Promise<Result<Actor>>;
  writer(pair: WriterPair, generation: string, verify: VerifyLease): Result<true>;
  connect(): ReturnType<typeof connectPickup>;
  start: typeof runSharedCycle;
  handoff: typeof runSharedHandoff;
}

const refused = { ok: false, reason: "verify installed writers, restart and explicit authority for this session, turn and step" } as const;
const uncertain = { ok: false, reason: "preserve work and reconcile the attempted step, ownership and registration before continuing" } as const;

const live: Deps = {
  runner: systemRunner, select: installedSelection, start: runSharedCycle, handoff: runSharedHandoff,
  async actor({ cwd, runtime, own }) {
    const native = await managedReaders(cwd, runtime);
    if (!native.ok || !sameSession(native.value.own, own)) return refused;
    const { holder, common, initial } = native.value;
    const self = initial.sessions.filter(row => sameSession(row.ref, own));
    const caller = self[0];
    if (self.length !== 1 || caller?.cwd !== cwd || caller.status !== "busy" || caller.attention
      || caller.parent || caller.continuation || initial.coverage.some(row => row.state !== "complete")) return refused;
    return { ok: true, value: { holder, common } };
  },
  writer(pair, generation, verifyLease) {
    const checked = installedPair(pair);
    return checked.ok ? verifyWriter({ projectDir: pair.cwd, own: pair.own, runner: systemRunner,
      installations: checked.value, inspectCandidate, verifyLease }, generation) : refused;
  },
  async connect() {
    const daemon = await localDaemon(systemAsyncRunner);
    return daemon.ok ? connectPickup(daemon.value.socketPath) : refused;
  },
};

export async function codexTurn(pair: Selection, prior: string | undefined, deps: Pick<Deps, "connect"> = live) {
  const connection = await deps.connect();
  if (!connection.ok) return false;
  const rpc = connection.value;
  try {
    const threadId = pair.own.id;
    const result = await rpc.request("thread/read", { threadId, includeTurns: false });
    if (!result.ok || !isRecord(result.value) || !isRecord(result.value.thread)) return false;
    const thread = result.value.thread;
    const session = codexSession(result.value, threadId, LOCAL_CODEX, new Date().toISOString());
    if (!session.ok || session.value.cwd !== pair.cwd || session.value.status !== "busy" || session.value.attention
      || !nativeRoot(thread)) return false;
    const seen = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    while (cursors.size < 20) {
      const page = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit: 20, ...(cursor && { cursor }) });
      if (!page.ok || !isRecord(page.value) || !Array.isArray(page.value.data)
        || !page.value.data.length || page.value.data.length > 20) return false;
      for (const turn of page.value.data) {
        if (!isRecord(turn) || !turnToken(turn.id) || seen.has(turn.id)) return false;
        if (!seen.size) {
          if (turn.id !== pair.selectionId || turn.status !== "inProgress") return false;
        } else if ((turn.status !== "completed" && turn.status !== "failed" && turn.status !== "interrupted")
          || (turn.id === prior && turn.status !== "completed")) return false;
        seen.add(turn.id);
      }
      if (!prior || seen.has(prior)) return true;
      if (!turnToken(page.value.nextCursor) || cursors.has(page.value.nextCursor)) return false;
      cursor = page.value.nextCursor;
      cursors.add(cursor);
    }
    return false;
  } finally { rpc.close(); }
}

function selected(request: InstalledCycleRequest, pair: Selection): boolean {
  const { expectedOwn, executionPath, action } = request;
  if (!turnToken(pair.selectionId) || !isDeepStrictEqual(expectedOwn, pair.own) || pair.runtime !== expectedOwn.source.runtime
    || pair.cwd !== request.cwd || pair.revision !== request.revision) return false;
  if (pair.runtime === "claude") return executionPath === pair.claudeRoot;
  if (pair.runtime !== "codex") return false;
  if (action === "handoff") return ["spec", "spec-handoff"].some(name => executionPath === join(pair.codexRoot, "skills", name, "SKILL.md"));
  const { values } = parseArgs({ args: [...request.args], options: {
    request: { type: "string" }, confirmed: { type: "boolean" }, skill: { type: "string" }, revision: { type: "string" },
  } });
  return values.skill === executionPath && values.revision === request.revision;
}

export function installerCatalogs(readers?: RestartCatalogs): RestartCatalogs | undefined {
  return readers ? { claude: readers.claude, codex: readers.codex } : undefined;
}

async function observe(request: InstalledCycleRequest, port: InstalledCyclePort, deps: Deps) {
  const { cwd, expectedOwn, executionPath, revision } = request;
  const pair = await deps.select({ cwd, expectedOwn: structuredClone(expectedOwn), executionPath, revision, read: port.read.bind(port) },
    undefined, installerCatalogs(port.catalogs));
  if (!pair.ok || !selected(request, pair.value)) return;
  const actor = await deps.actor(structuredClone(pair.value));
  if (actor.ok) return structuredClone({ request, selection: pair.value, ...actor.value });
}

async function consent(scope: Scope, port: InstalledCyclePort) {
  const signal = AbortSignal.timeout(15_000);
  const timeout = Promise.withResolvers<typeof refused>();
  signal.addEventListener("abort", () => timeout.resolve(refused), { once: true });
  const result = await Promise.race([port.authorize(structuredClone(scope), signal), timeout.promise]);
  if (signal.aborted || !result.ok) return;
  const { turn } = result.value;
  const { selection, priorTurn } = scope;
  if (!turnToken(turn) || (selection.runtime === "codex" && selection.selectionId !== turn)
    || (turn === priorTurn && scope.request.action !== "file-note")) return;
  const completed = priorTurn && priorTurn !== turn ? { completed: priorTurn } : {};
  if (isDeepStrictEqual(result.value, { scope, turn, approved: true, restarted: true, ...completed })) return turn;
}

export function runInstalledFileHandoff(input: Extract<InstalledCycleRequest, { action: "handoff" }>,
  port: InstalledCyclePort, history: FileHistory, retry?: RetryPermit) {
  const approved = structuredClone(history);
  return runInstalledCycle(input, port, {
    ...live, handoff: (step, _, readers) => runSharedHandoff(step, undefined, readers, approved, retry),
  });
}

export async function runInstalledCycle(input: InstalledCycleRequest, port: InstalledCyclePort, deps: Deps = live) {
  let attempted = false;
  try {
    const request = structuredClone(input);
    if (request.shared !== true || !request.generation || !port.authorize || !port.read
      || "runtime" in request || "codexRoot" in request || "claudeRoot" in request
      || !["resume", "execute", "confirm", "sync", "file-note", "handoff"].includes(request.action)) return refused;
    const scope: Scope | undefined = await observe(request, port, deps);
    if (!scope) return refused;
    const { cwd, expectedOwn, generation, target } = request;
    const path = entryFile(gitAt(cwd, deps.runner), expectedOwn, target);
    if (!path.ok) return refused;
    const file = path.value;
    const marker = file + ".installed";
    const before = readEntry(marker);
    const priorTurn = previousTurn(scope, file, before);
    if (priorTurn === false) return refused;
    const turn = await consent({ ...scope, ...(priorTurn && { priorTurn }) }, port);
    if (!turn) return refused;
    const { selection } = scope;
    const check = async (verify: VerifyLease) => {
      if (!isDeepStrictEqual(scope, await observe(request, port, deps))) return refused;
      if (selection.runtime === "codex" && !await codexTurn(selection, priorTurn, deps)) return refused;
      return deps.writer(selection, generation, verify);
    };
    const allowed = await withWorkspaceLease<true>(cwd, deps.runner, async (verify) => {
      if (!(await check(verify)).ok) return refused;
      if (readEntry(marker) !== before || previousTurn(scope, file, before) !== priorTurn) return refused;
      return verify();
    });
    if (!allowed.ok) return refused;
    const { runtime, codexRoot, claudeRoot } = selection;
    const { executionPath, ...step } = request;
    const roots = { runtime, codexRoot, claudeRoot };
    const readers = cycleReaders(scope, {
      runner: deps.runner, native: deps.native ?? managedReaders,
      readHost: (deps.host ?? installedWriterHost)({ cwd, expectedOwn, executionPath, revision: request.revision, read: port.read.bind(port) },
        installerCatalogs(port.catalogs)),
      async current() {
        if (runtime === "codex" && !await codexTurn(selection, priorTurn, deps)) return false;
        return readEntry(marker) === before
          && ((step.action !== "file-note" && step.action !== "handoff") || previousTurn(scope, file, before) === priorTurn);
      },
    });
    attempted = true;
    if (step.action === "handoff") return await deps.handoff({ ...step, ...roots }, undefined, readers);
    const result = await deps.start({ ...step, ...roots }, undefined, readers);
    if (!result.ok || result.value.kind === "local-note" || result.value.kind === "reorient") return result;
    const { value } = result;
    const key = value.kind === "ready" ? receiptKey(value.receipt) : value.syncReceipt ? syncKey(value.syncReceipt) : value.orientation;
    if (!key || (value.kind === "orientation" && value.orientation && value.syncReceipt)) return uncertain;
    const stage = value.kind === "orientation" && value.syncReceipt ? "sync" : value.kind;
    const saved = await withWorkspaceLease<true>(cwd, deps.runner, async (verify) => {
      const inferred = value.kind === "orientation" && activeOrientation();
      if (inferred && !await inferred.current()) return uncertain;
      if (!(await check(verify)).ok || readEntry(marker) !== before) return uncertain;
      const text = entryMarker(scope, file, turn, stage, key);
      return text && verify().ok && changeIfUnchanged(marker, before, text) ? { ok: true, value: true } : uncertain;
    });
    return saved.ok ? result : uncertain;
  } catch { return attempted ? uncertain : refused; }
}
