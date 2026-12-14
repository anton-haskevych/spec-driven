import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { matchingMirror } from "../claims/managed-owner";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { loadSettings } from "../playbook/settings";
import { recordViewOf } from "../record/read";
import { observeLaunchedPeer } from "../runtime/codex/active-capture";
import { originalProof } from "../runtime/codex/entry-recovery";
import { installerCatalogs, previousTurn } from "../runtime/codex/installed-cycle";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { installedSelection } from "../runtime/codex/installed-selection";
import { entryFile, readEntry } from "../runtime/codex/managed-entry-intent";
import { pickupSource } from "../runtime/codex/native-execute-entry";
import { entryOperation } from "../runtime/codex/shared-handoff";
import { sameSession, sameSource } from "../runtime/identity";
import { editRefs, editRegistration } from "../runtime/managed-edit-checks";
import { withWorkspaceLease } from "../workspaces/coordination";
import { executionApproval } from "./interactive-request-approval";
import { interactiveHost } from "./interactive-request-host";
import { currentCheckout } from "./managed";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { numberedRequest } from "./numbered-menu";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
const limitation = "A second launch needs coordinated approval for both receivers. No other row was started.";
const unavailable = { kind: "unverified", message: "Cannot verify the current receiver. Preserve its reservation. " + limitation } as const;
const changed = { ok: false, reason: unavailable.message } as const;

function heldEntry(host: Host, attempt: PendingInteractiveLaunch, inputs: RuntimeBoardInputs) {
  const { observed, target } = attempt;
  if (!observed || !currentCheckout(host.snapshot.cwd, target, systemRunner)) return false;
  const { ref: own, firstTurn } = observed;
  const { spec, phase, cwd, branch, commit } = target;
  const { generation, holder, common, originKey } = host.snapshot;
  const local = inputs.documents.filter(({ claim }) => sameSession(claim.ref, own) || claim.workspace === cwd);
  const remote = inputs.remoteDocuments?.filter(({ document: { claim } }) => claim.spec === spec && claim.phase === phase);
  const [mirror] = local;
  const held = remote?.[0];
  if (local.length !== 1 || !mirror || remote?.length !== 1 || !held || !matchingMirror(mirror, held, holder)
    || !sameSession(mirror.claim.ref, own) || mirror.claim.workspace !== cwd || mirror.claim.branch !== branch
    || mirror.claim.spec !== spec || mirror.claim.phase !== phase || inputs.plans.pending) return false;
  const git = gitAt(cwd, systemRunner);
  const file = entryFile(git, own, target);
  if (!file.ok || readEntry(file.value + ".handoff") !== undefined) return false;
  const saved = parseJson(readEntry(file.value) ?? "");
  if (!isRecord(saved) || !isRecord(saved.target)) return false;
  const source = pickupSource(saved);
  if (!source || source.originKey !== originKey) return false;
  const pickup = { spec, phase, branch, head: commit, defaultBranch: inputs.base.branch, docs: loadSettings(cwd).docs,
    ...(saved.target.fresh === true && { fresh: true as const }) };
  const actor = { own, holder, runner: systemRunner };
  const op = entryOperation({ cwd, generation, target: pickup, plan: source.plan, shared: true, runtime: "codex" }, saved, actor);
  if (op?.action !== "execute") return false;
  const original = originalProof(cwd, op, actor);
  if (!original || !original.proof.matchesClaim({ local: mirror, remote: held, originKey })) return false;
  const { receipt } = original;
  const selection = { runtime: "codex" as const, own, cwd, selectionId: firstTurn, revision: target.installation.revision,
    codexRoot: target.installation.root, claudeRoot: host.pair[0]!.candidate.root };
  const request = { action: "update" as const, target: pickup, generation, receipt };
  return previousTurn({ selection, request, common, holder }, file.value, readEntry(file.value + ".installed")) === firstTurn
    && editRegistration(git, cwd, pickup, own, holder, receipt.registration, recordViewOf(inputs.plans.record))
    && editRefs(git, inputs, pickup, commit) && original.current();
}

export async function readNumberedPeer(argv: readonly string[], readers?: RestartCatalogs) {
  try {
    const request = numberedRequest(["reconcile", ...argv]);
    if (!request || request.host === "claude" || !request.selection.turn.preview) return unavailable;
    const { text, selection } = request;
    const catalogs = installerCatalogs(readers);
    const host = await interactiveHost("reconcile", text, catalogs, selection.turn);
    if (!host.ok || !selection.matches(host)) return unavailable;
    const { common, originKey, holder, cwd, own, endpoint } = host.snapshot;
    const launches = pendingInteractiveLaunches(stateDirIn(common));
    if (!launches.ok || launches.value.length !== 1) return unavailable;
    const [attempt] = launches.value;
    if (!attempt?.observed || attempt.target.mode !== "execute" || !sameSource(attempt.observed.ref.source, LOCAL_CODEX)
      || attempt.target.spec !== request.spec || attempt.target.phase !== request.phase) return unavailable;
    const approval = executionApproval(common, attempt.observed.ref, holder, originKey, attempt, catalogs?.codex, true);
    if (!approval || !approval.current()) return unavailable;
    const { target } = attempt;
    const pair = await installedSelection({
      cwd, expectedOwn: own, revision: target.installation.revision, executionPath: host.capture.executionPath,
      async read(dir, source, signal) {
        if (dir !== cwd || signal.aborted || !selection.matches(host) || !approval.current()) return changed;
        const snapshot = { cwd, source, state: "complete" } as const;
        if (source.runtime === "claude") return { ok: true, value: { ...snapshot, sessions: [] } };
        const self = await host.capture.refresh(signal);
        if (!self.ok || !sameSource(source, LOCAL_CODEX)) return changed;
        const peer = await observeLaunchedPeer(attempt, endpoint, signal, catalogs?.codex);
        if (!peer || !approval.witnessedPair(host, peer)) return changed;
        return { ok: true, value: { ...snapshot, sessions: [self.value, peer] } };
      },
    }, undefined, catalogs);
    if (!pair.ok || pair.value.selectionId !== host.capture.selectionId || pair.value.codexRoot !== target.installation.root
      || pair.value.claudeRoot !== host.pair[0]?.candidate.root) return unavailable;
    const workspace = host.workspace();
    const check = await withWorkspaceLease(cwd, systemRunner, async verify => {
      if (!workspace.verifyWriter(verify).ok || !selection.matches(host)) return changed;
      const inputs = await workspace.readBoard();
      if (!inputs.ok || !heldEntry(host, attempt, inputs.value)) return changed;
      const peer = await observeLaunchedPeer(attempt, endpoint, AbortSignal.timeout(5000), catalogs?.codex);
      return peer && approval.witnessedPair(host, peer) && await host.valid() && selection.matches(host)
        && isDeepStrictEqual(pendingInteractiveLaunches(stateDirIn(common)), launches)
        && approval.current() && workspace.verifyWriter(verify).ok ? { ok: true, value: true } : changed;
    });
    return check.ok ? { kind: "verified", number: Number(selection.number), message: limitation } as const : unavailable;
  } catch { return unavailable; }
}
