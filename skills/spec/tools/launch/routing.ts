import { BOARD_VERSION, type Board, type ReadyRow } from "../board/model";
import { isPrGroup } from "../claims/pr-claim";
import { fullCommit } from "../core/commit";
import { isOffered } from "../core/people";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { DEFAULT_PR_GROUP, prBranch } from "../plan/docs/pr-doc";
import { sameSession, sameSource } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef } from "../runtime/sessions";
import type { ManagedTarget } from "../trees/managed-state";
import type { InteractiveRequest, InteractiveTarget, LaunchEvidence } from "./interactive";
import { checkoutPath, launchRequest, terminalWord } from "./request";

export interface NextSessions {
  session: SessionRef;
  repo: string;
  here: string;
  me?: string;
  rows: readonly ReadyRow[];
}

export interface RoutingEvidence {
  session: SessionRef;
  board: Board;
  targets: readonly ManagedTarget[];
  installations: readonly LaunchEvidence["installation"][];
}

export interface ManagedLaunchInput {
  number: number;
  request: InteractiveRequest;
  assignment: ManagedTarget;
}

export interface Selection {
  routes: ManagedLaunchInput[];
  deferred: number[];
}

export function nextSessions(session: SessionRef, board: Board, rows: readonly ReadyRow[]): NextSessions {
  const { repo, here, me } = board;
  return structuredClone({ session, repo, here, me, rows });
}

export function routeContinuations(
  choice: { reply: string; host?: string }, latest: NextSessions | undefined, evidence: RoutingEvidence,
): Result<Selection> {
  const { session, board } = evidence;
  if (!latest || !sameSession(latest.session, session) || latest.repo !== board.repo || latest.here !== board.here
    || latest.me !== board.me || latest.rows.length > 3) {
    return { ok: false, reason: "show Next sessions again in this session and checkout" };
  }
  const numbers = rowNumbers(choice.reply);
  if (!numbers.length || numbers.some((number) => !latest.rows[number - 1])) {
    return { ok: false, reason: "choose numbers from the displayed Next sessions" };
  }
  const host = selectInstallation(evidence, choice.host);
  if (!host.ok) return host;
  if (board.version !== BOARD_VERSION || board.base.mode !== "fetched" || !fullCommit(board.base.sha)
    || board.footer.sessions !== undefined || board.footer.observation?.length) {
    return { ok: false, reason: "need a current board with complete session and plan evidence" };
  }
  const routes: ManagedLaunchInput[] = [];
  const deferred: number[] = [];
  for (const number of numbers) {
    const shown = latest.rows[number - 1]!;
    const selected = routeRow(shown, latest.rows, evidence, host.value);
    if (!selected.ok) return { ok: false, reason: `row ${number}: ${selected.reason}` };
    if (routes.some(({ request }) => request.cwd === selected.value.request.cwd)) deferred.push(number);
    else routes.push({ number, ...selected.value });
  }
  return { ok: true, value: { routes, deferred } };
}

function rowNumbers(reply: string): number[] {
  if (!terminalWord(reply)) return [];
  const text = reply.trim();
  if (/^(go|yes)$/i.test(text)) return [1];
  const tokens = text.replace(/^start +/i, "").split(/ +and +| *, *| +/i);
  return tokens.every((token) => /^[1-9]\d*$/.test(token)) ? [...new Set(tokens.map(Number))] : [];
}

export function selectInstallation({ session, installations }: Pick<RoutingEvidence, "session" | "installations">, host?: string): Result<LaunchEvidence["installation"]> {
  const sources = installations.map(({ source }) => source);
  const bound = resolveIdentity({ binding: session, sources, env: {} });
  if (!bound.ok) return bound;
  const own = bound.value.source;
  const matches = installations.filter(({ source }) =>
    host === undefined || host === own.runtime ? sameSource(source, own) : source.runtime === host);
  if (matches.length !== 1 || !matches[0]) {
    return { ok: false, reason: matches.length ? "ambiguous launch host" : "unsupported or unavailable launch host" };
  }
  return { ok: true, value: matches[0] };
}

function readyWorkspace(row: ReadyRow): string | undefined {
  if (!row.safe || row.treeBusy !== undefined || row.readyIn || row.onlyOn !== undefined || row.stale !== undefined
    || !row.target || !("workspace" in row.target) || "newWorktree" in row.target) return;
  return checkoutPath(row.target.workspace) ? row.target.workspace : undefined;
}

function routeRow(
  shown: ReadyRow, displayed: readonly ReadyRow[], { board, targets }: RoutingEvidence, installed: LaunchEvidence["installation"],
): Result<Omit<ManagedLaunchInput, "number">> {
  const { spec, phase, next } = shown;
  if (next !== "execute" || !phase) return { ok: false, reason: "only explicit execute rows support this continuation" };
  const args = [next, spec, phase];
  const parsed = launchRequest(args, "interactive");
  if (!parsed.ok || parsed.value.target !== phase) return { ok: false, reason: "invalid continuation target" };
  const sameWork = (row: Pick<ReadyRow, "spec" | "phase">) => row.spec === spec && row.phase && samePhase(row.phase, phase);
  const matches = board.lanes.ready.filter(sameWork);
  const current = matches[0];
  if (displayed.filter(sameWork).length !== 1 || matches.length !== 1 || !current || board.footer.duplicates.includes(spec)
    || board.lanes.inFlight.some(sameWork) || board.lanes.blocked.some(sameWork)
    || current.next !== next || current.phase !== phase || current.title !== shown.title
    || current.prGroup !== shown.prGroup || current.owner !== shown.owner) {
    return { ok: false, reason: "selected work changed or is ambiguous. Refresh Next sessions" };
  }
  if (!isOffered(current.owner, board.me ?? "")) return { ok: false, reason: "the spec owner does not match the current user" };
  const cwd = readyWorkspace(current);
  if (!cwd || cwd === board.here || cwd === board.mainCheckout || readyWorkspace(shown) !== cwd) {
    return { ok: false, reason: "need a ready phase in the same free existing tree" };
  }
  const assigned = assignedTree(current, cwd, targets, board);
  if (!assigned.ok) return assigned;
  const { source, root, revision } = installed;
  const request = { args, source: { ...source }, root, revision, cwd, commit: assigned.value.head };
  return { ok: true, value: { request, assignment: assigned.value } };
}

function assignedTree(current: ReadyRow, cwd: string, targets: readonly ManagedTarget[], board: Board): Result<ManagedTarget> {
  const { spec } = current;
  const group = current.prGroup ?? DEFAULT_PR_GROUP;
  if (!isPrGroup(group)) return { ok: false, reason: "invalid PR group" };
  const branch = prBranch(spec, group);
  const alias = board.lanes.ready.some((row) => row.next === "execute" && (row.spec !== spec || (row.prGroup ?? DEFAULT_PR_GROUP) !== group)
    && prBranch(row.spec, row.prGroup ?? DEFAULT_PR_GROUP) === branch);
  if (alias) return { ok: false, reason: "multiple PR groups map to the same branch" };
  const choices = targets.filter((target) => target.path === cwd || target.branch === branch);
  const target = choices[0];
  if (choices.length !== 1 || !target || target.path !== cwd || target.branch !== branch || !fullCommit(target.head)
    || target.base.head !== board.base.sha || target.base.branch !== board.base.branch) {
    return { ok: false, reason: "need one assigned checkout on the current base" };
  }
  return { ok: true, value: structuredClone(target) };
}

type Receipt = { id: string; target: InteractiveTarget };
type Failure = { ok: false; reason: string; number?: number };
type Acknowledgement = Receipt & { kind: "acknowledged" };
export type Delivery = { ok: true; value: Acknowledgement } | Stopped;

interface Progress {
  acknowledged: (Acknowledgement & { number: number })[];
  uncertain: (ManagedLaunchInput & Partial<Receipt> & { reason: string })[];
  deferred: number[];
  unsent: number[];
}

type Stopped = Failure & {
  kind?: "outcome-unknown" | "unsent";
  id?: string;
  target?: InteractiveTarget;
};

type BatchResult = Progress & ({ ok: true } | (Stopped & {
  skipped: number[];
  retry?: () => Promise<BatchResult>;
}));

export type ContinuationResult = Failure | BatchResult;

// Installed approvals authorize one launch. A missing id is never a lookup by target.
export function singleDelivery(result: ContinuationResult) {
  if (!("uncertain" in result)) return { kind: "blocked", reason: result.reason } as const;
  const { acknowledged, uncertain } = result;
  if (!result.ok && !acknowledged.length && !uncertain.length)
    return { kind: "blocked", reason: result.reason } as const;
  const id = result.ok ? acknowledged[0]?.id : uncertain[0]?.id;
  if (!id?.trim() || acknowledged.length + uncertain.length !== 1) return { kind: "pending" } as const;
  return { kind: "attempt", id, acknowledged: result.ok } as const;
}

interface Operations {
  check(routes: ManagedLaunchInput[]): Promise<Result<true>>;
  send(routes: ManagedLaunchInput[]): Promise<Delivery>;
}

export function deliverSelection({ routes, deferred }: Selection, operations: Operations): Promise<BatchResult> {
  const progress: Progress = { acknowledged: [], uncertain: [], deferred, unsent: [] };
  const numbers = (rows: ManagedLaunchInput[]) => rows.map(row => row.number);

  function stopped(failure: Stopped, pending: ManagedLaunchInput[], skipped = pending): BatchResult {
    const snapshot = structuredClone({ ...progress, ...failure, unsent: numbers(pending), skipped: numbers(skipped) });
    if (!pending.length || pending[0]?.request.args[0] !== "execute") return snapshot;
    let consumed = false;
    return { ...structuredClone(snapshot), retry() {
      if (consumed) return Promise.resolve({ ...snapshot, reason: "retry already used" });
      consumed = true;
      return run(pending);
    } };
  }

  async function run(pending: ManagedLaunchInput[]): Promise<BatchResult> {
    try {
      const ready = await operations.check(pending);
      if (!ready.ok) return stopped(ready, pending);
    } catch {
      return stopped({ ok: false, reason: "cannot verify continuation" }, pending);
    }
    for (const [index, route] of pending.entries()) {
      const remaining = pending.slice(index);
      const { number } = route;
      const result = await attempt(operations, remaining);
      if (result.ok) {
        progress.acknowledged.push({ ...result.value, number });
        continue;
      }
      const skipped = remaining.slice(1);
      if (result.kind === "unsent" && !("id" in result) && !("target" in result))
        return stopped({ ...result, number }, remaining, skipped);
      const receipt: Partial<Receipt> = {};
      if (result.id) receipt.id = result.id;
      if (result.target) receipt.target = result.target;
      progress.uncertain.push({ ...route, ...receipt, reason: result.reason });
      return stopped({ ok: false, reason: result.reason, number, kind: "outcome-unknown", ...receipt }, skipped);
    }
    if (progress.uncertain.length)
      return stopped({ ok: false, reason: "reconcile uncertain deliveries before continuing" }, []);
    return { ok: true, ...structuredClone(progress) };
  }

  return run(routes);
}

async function attempt(operations: Operations, remaining: ManagedLaunchInput[]): Promise<Delivery> {
  try {
    return structuredClone(await operations.send(remaining));
  } catch {
    return { ok: false, reason: "lost delivery reply. Reconcile the pending launch" };
  }
}
