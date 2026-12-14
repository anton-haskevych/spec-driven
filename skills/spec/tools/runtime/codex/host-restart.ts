import { realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../../claims/managed-store";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { NumberedTurn } from "../../launch/numbered-choice";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSource } from "../identity";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { runInstalledRestart, type RestartApproval, type RestartCatalogs } from "./installed-restart";
import { installedSelection, type InstalledSelection } from "./installed-selection";
import { HeldReceiver, inspectReservation, type Inspection, type HeldReconciliation, type SelectedReconciliation } from "./held-receiver";
import { initialWriterProject } from "./writer-project";
import { managedReaders } from "./managed";

const stale = { ok: false, reason: "Restart evidence changed or is unavailable. Check this checkout and both installed writers again." } as const;
const declined = { ok: false, reason: "No exact confirmation of the preceding restart question in this session." } as const;
const answer = "Yes, activate";

// Only catalog reads are replaceable for isolated installations. Live identity, input,
// occupancy, ownership and approval remain bound to the executing hosts.
export async function readRestartHost(stage: "question" | "reply" | HeldReconciliation | SelectedReconciliation, readers?: RestartCatalogs, numbered?: NumberedTurn,
  history?: Parameters<typeof captureRestartCodex>[4], inspection?: Inspection) {
  const catalogs = readers ? { codex: readers.codex, claude: readers.claude } : undefined;
  const cwd = realpathSync(process.cwd());
  const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../../..")));
  if (!assets.ok) return stale;
  const { root, revision, version } = assets.value;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok) return stale;
  const recovery = typeof stage === "object" ? await HeldReceiver.read(stage, native.value) : undefined;
  if (typeof stage === "object" && (!recovery || history || ("held" in stage && numbered))) return stale;
  if (inspection && (stage !== "reply" || history)) return stale;
  const inspected = inspection && inspectReservation(inspection, native.value.common);
  if (inspection && "receipt" in inspection && !inspected) return stale;
  const pending = recovery ?? inspected;
  if (!(await initialWriterProject(cwd, native.value, systemRunner, pending)).ok || (pending && !pending.pending())) return stale;
  const { own, holder, common } = native.value;
  const origin = () => claimOriginKey(gitAt(cwd, systemRunner));
  const initial = origin();
  if (!initial.ok || !initial.value) return stale;
  const captured = await captureRestartCodex({ cwd, expectedOwn: own, revision }, typeof stage !== "object" ? stage : "held" in stage ? "reply" : stage.selection, catalogs?.codex,
    undefined, history, numbered);
  if (!captured.ok || (typeof stage === "object" && !captured.value.matchesRequest("held" in stage ? stage.held.text : stage.request))) return stale;
  const { executionPath, refresh } = captured.value;
  if (!["spec", "spec-execute"].some(name => executionPath === join(root, "skills", name, "SKILL.md"))) return stale;

  const unchanged = () => {
    const current = origin();
    return current.ok && current.value === initial.value && realpathSync(process.cwd()) === cwd && (!recovery || recovery.current()) && (!inspected || inspected.pending());
  };
  const input: InstalledSelection = {
    cwd, executionPath, revision, expectedOwn: own,
    async read(dir, source, signal) {
      if (signal.aborted || dir !== cwd || !unchanged()) return stale;
      const snapshot = { source, cwd, state: "complete" } as const;
      // writerParticipation rejects unrepresented occupants using the independent native snapshot.
      if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
      if (!sameSource(source, LOCAL_CODEX)) return stale;
      const row = await refresh(signal);
      return row.ok && unchanged() ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : stale;
    },
  };
  return { ok: true, input, version, holder, common, catalogs, recovery, originKey: initial.value, capture: captured.value, unchanged } as const;
}

export async function restart(stage: "question" | "reply", readers?: RestartCatalogs, expectedRequest?: "restart writers"): Promise<Result<string>> {
  const host = await readRestartHost(stage, readers);
  if (!host.ok) return host;
  const { input, version, holder, common, catalogs, originKey, capture, unchanged } = host;
  const { cwd, executionPath } = input;
  if (expectedRequest !== undefined && (!capture.matchesRequest(expectedRequest)
    || executionPath !== join(import.meta.dir, "../../../../..", "skills/spec/SKILL.md"))) return stale;
  const { selectionId, binding, refresh, matchesQuestion, matchesAnswer } = capture;
  const selected = await installedSelection(input, undefined, catalogs);
  if (!selected.ok || selected.value.selectionId !== selectionId || !unchanged()) return stale;
  const { selectionId: activeTurn, ...pair } = selected.value;
  const operation = { action: "activate", restarted: true } as const;
  const scope = { ...pair, common, holder, executionPath, operation };
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([scope, originKey, binding]), "hex").slice(0, 32);
  const question = [
    "Have you finished all older spec sessions and background jobs and restarted any you still need?",
    "Reply “" + answer + "” to confirm and enable Claude and Codex writers for " + JSON.stringify(cwd)
      + " with spec-driven " + version + ". This only enables the writers. It starts no work and publishes nothing.",
    "Restart check " + key,
  ].join("\n\n");
  if (stage === "question") return { ok: true, value: question };
  if (!matchesQuestion(question)) return stale;
  if (!matchesAnswer(answer)) return declined;

  const approval: RestartApproval = { ...scope, selectionId: activeTurn };
  return runInstalledRestart({
    ...input, restarted: true,
    async readApproval() {
      const current = await refresh();
      return current.ok && unchanged() ? { ok: true, value: approval } : stale;
    },
  }, catalogs);
}

export function prepareHostRestart() {
  return restart("question").catch(() => stale);
}

export function confirmHostRestart() {
  return restart("reply").catch(() => stale);
}
