import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { stateDirIn } from "../../core/git";
import { systemRunner } from "../../core/run";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "../../launch/managed-terminal-state";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readProofFile } from "../codex/launch-witness";
import { currentCheckout } from "../codex/terminal-proof";
import { sameSource } from "../identity";
import { captureActiveClaude } from "./active-capture";
import { prepareClaude } from "./launch";
import { readPickupTurns } from "./pickup-authority-transcript";

export const inviteFile = (common: string, id: string) => join(common, "spec-driven-claude-invite-" + id + ".json");
export const digest = (input: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(input), "hex");
const pending = { ok: false, reason: "Claude delivery is unverified. Preserve the reservation and do not relaunch." } as const;

type Transcript = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;

export function firstClaudeTurn(attempt: PendingInteractiveLaunch, turn: Transcript["current"], file: Transcript["file"]) {
  const { target } = attempt;
  const launch = prepareClaude({ subCommand: target.mode, spec: target.spec, target: target.phase, hold: target.mode === "babysit" }, {});
  const { final, ...current } = turn;
  if (!launch.ok || current.promptIndex !== 1 || current.turnIndex !== 1 || current.text !== launch.value.prompt) return;
  return { firstTurn: current.id, pin: digest([attempt, current, file]) };
}

export async function firstClaudeRequest(attempt: PendingInteractiveLaunch, signal: AbortSignal) {
  const { id, target } = attempt;
  if (attempt.observed || (target.mode !== "execute" && !(target.mode === "babysit" && target.hold))
    || !sameSource(target.installation.source, CLAUDE_CODE_SOURCE)) return;
  const transcript = await readPickupTurns(defaultClaudeHome({}), target.cwd, id, signal);
  if (!transcript || signal.aborted || transcript.turns.length !== 1) return;
  return firstClaudeTurn(attempt, transcript.current, transcript.file);
}

export async function witnessClaudeDelivery(request: string) {
  try {
    const signal = AbortSignal.timeout(12_000);
    const active = await captureActiveClaude(signal);
    if (!active.ok) return pending;
    const caller = active.value.receipt;
    const { common, cwd, ref, pid, procStart, assetsAtEntry } = caller;
    const reservation = () => {
      const launches = pendingInteractiveLaunches(stateDirIn(common));
      if (!launches.ok) return;
      return launches.value.find(row => row.id === ref.id && row.target.cwd === cwd && !row.observed);
    };
    const attempt = reservation();
    if (!attempt || !sameSource(ref.source, CLAUDE_CODE_SOURCE)) return pending;
    const { target } = attempt;
    const { version, revision, root } = target.installation;
    const command = [target.mode, target.spec, target.phase, ...(target.mode === "babysit" ? ["hold"] : [])];
    if (!isDeepStrictEqual({ version, revision, root }, assetsAtEntry)
      || request.replace(/\n$/, "") !== command.join(" ")) return pending;
    const path = inviteFile(common, attempt.id);
    const invitation = readProofFile(path);
    if (!invitation || !/^[a-f0-9]{64}$/.test(invitation)) return pending;
    const first = await firstClaudeRequest(attempt, signal);
    if (!first || !currentCheckout(cwd, target, systemRunner)) return pending;
    const verified = await active.value.refresh(signal);
    if (!verified.ok || !isDeepStrictEqual(verified.value, caller)
      || !isDeepStrictEqual(first, await firstClaudeRequest(attempt, signal))
      || !currentCheckout(cwd, target, systemRunner) || !isDeepStrictEqual(attempt, reservation())
      || readProofFile(path) !== invitation || signal.aborted) return pending;
    const witness = digest([invitation, first, { pid, procStart }]);
    if (createExclusive(path + ".witness", witness, crypto.randomUUID()))
      return { ok: true, value: { kind: "witnessed" } } as const;
  } catch { return pending; }
  return pending;
}
