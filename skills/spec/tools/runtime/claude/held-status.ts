import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { gitAt, stateDirIn } from "../../core/git";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { githubRepository } from "../../launch/held-pr-reader";
import { heldRecord } from "../../launch/held-record";
import { observedRouting } from "../../launch/interactive-request-host";
import { launchTitle } from "../../launch/title";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { inspectCandidate } from "../codex/candidate";
import { verifiedHeldStatus, type HeldStatusHost } from "../codex/held-status";
import { configuredCodexInstallation } from "../codex/installation-rpc";
import { readProofFile } from "../codex/launch-witness";
import { managedReaders } from "../codex/managed";
import { installedPair } from "../codex/ownership-entry";
import { localDaemon } from "../codex/probe";
import { pinThreadDirectories } from "../codex/workspace-entry";
import { socketInstance, writerInstance } from "../codex/writer-instance";
import { sameSession, sameSource, sessionKey } from "../identity";
import { readWriterGeneration, verifyWriter } from "../writer-contract";
import { captureActiveClaude, type ClaudeEntryReceipt } from "./active-capture";
import { digest, firstClaudeTurn, inviteFile } from "./interactive-witness";
import { readPickupTurns } from "./pickup-authority-transcript";

type Receipt = NonNullable<ReturnType<typeof heldRecord>>;
const pending = { ok: false, status: "pending", reason: "Cannot verify the live Claude receiver. Preserve the PR hold." } as const;

async function observedRequest(caller: ClaudeEntryReceipt, saved: Receipt, signal: AbortSignal) {
  const { ref, common, cwd, pid, procStart } = caller;
  const { observed, ...attempt } = saved.attempt;
  if (!observed || !sameSession(ref, observed.ref) || attempt.id !== ref.id) return;
  const path = inviteFile(common, attempt.id);
  const invitation = readProofFile(path);
  const witness = readProofFile(path + ".witness");
  if (!invitation || witness !== saved.context.receiver) return;
  const history = await readPickupTurns(defaultClaudeHome({}), cwd, ref.id, signal);
  const original = history?.turns[0];
  if (!history || !original?.final || history.current.text !== original.text || history.current.id === original.id) return;
  const first = firstClaudeTurn(attempt, original, history.file);
  if (!first || first.firstTurn !== observed.firstTurn || digest([invitation, first, { pid, procStart }]) !== witness) return;
  return digest(history);
}

export async function claudeHeldStatus(request: string) {
  try {
    const signal = AbortSignal.timeout(30_000);
    const active = await captureActiveClaude(signal);
    if (!active.ok || process.env.CODEX_HOME) return pending;
    const caller = active.value.receipt;
    const { ref: own, common, cwd, pid, procStart, assetsAtEntry } = caller;
    if (!sameSource(own.source, CLAUDE_CODE_SOURCE)) return pending;
    const saved = heldRecord(common, own, cwd);
    if (!saved || !githubRepository(saved.context.base.url)) return pending;
    const { spec, group, installation } = saved.target;
    if (request.replace(/\n$/, "") !== "babysit " + spec + " " + group + " hold"
      || !isDeepStrictEqual(installation, { ...assetsAtEntry, source: own.source, skill: join(assetsAtEntry.root, "skills/spec/SKILL.md") }))
      return pending;
    const first = await observedRequest(caller, saved, signal);
    if (!first) return pending;
    const daemon = await localDaemon(systemAsyncRunner);
    if (!daemon.ok) return pending;
    const endpoint = daemon.value.socketPath;
    const instances = () => [socketInstance(endpoint), writerInstance(stateDirIn(common, "writer-floor.json"))];
    const identity = instances();
    const installed = configuredCodexInstallation();
    const { root: claudeRoot, revision, version } = assetsAtEntry;
    const peer = () => installed({ cwd, endpoint, revision, source: LOCAL_CODEX }, signal);
    const codex = await peer();
    if (!codex.ok || codex.value.version !== version) return pending;
    const pair = installedPair({ runtime: "claude", cwd, revision, claudeRoot, codexRoot: codex.value.root });
    const native = await managedReaders(cwd, "claude");
    const origin = () => claimOriginKey(gitAt(cwd, systemRunner));
    const initial = origin();
    if (!initial.ok || !initial.value || !pair.ok || !native.ok || native.value.common !== common || !sameSession(native.value.own, own))
      return pending;
    const { holder, initialClaudeProcesses, read } = native.value;
    if (!isDeepStrictEqual(initialClaudeProcesses.get(sessionKey(own)), { pid, procStart })) return pending;
    const current = () => !signal.aborted && isDeepStrictEqual(initial, origin()) && isDeepStrictEqual(identity, instances());
    const writer = { projectDir: cwd, own, installations: pair.value, inspectCandidate, runner: systemRunner };
    const floor = await withWorkspaceLease(cwd, systemRunner, async verifyLease => readWriterGeneration({ ...writer, verifyLease }));
    if (!floor.ok || !current()) return pending;
    const generation = floor.value;
    const selected = pair.value.map(({ source, candidate }) => ({
      source, ...candidate, skill: join(candidate.root, "skills/spec/SKILL.md"),
    }));
    const pin = pinThreadDirectories(native.value.initial);
    const valid = async () => {
      if (!current() || !isDeepStrictEqual(await peer(), codex)) return false;
      const fresh = await active.value.refresh(signal);
      return fresh.ok && isDeepStrictEqual(caller, fresh.value) && await observedRequest(caller, saved, signal) === first && current();
    };
    const host: HeldStatusHost = {
      snapshot: { own, cwd, common, holder, originKey: initial.value, endpoint, identity, generation, selected },
      valid,
      workspace: () => ({
        verifyWriter: verifyLease => current() ? verifyWriter({ ...writer, verifyLease }, generation) : pending,
        async readBoard() {
          if (!await valid()) return pending;
          const result = pin(await read());
          if (!result.ok || !current() || !isDeepStrictEqual(initialClaudeProcesses, result.value.claudeProcesses)) return pending;
          const session = result.value.snapshot.sessions.find(s => sameSession(s.ref, own));
          const start = result.value.startDirs.get(sessionKey(own));
          if (session?.cwd !== cwd || session.status !== "busy" || session.parent || session.continuation || session.attention
            || session.name !== launchTitle(spec, "babysit", group) || (start !== undefined && start !== cwd)) return pending;
          return observedRouting(result.value, cwd, own, selected);
        },
      }),
    };
    return await verifiedHeldStatus(host, saved);
  } catch { return pending; }
}
