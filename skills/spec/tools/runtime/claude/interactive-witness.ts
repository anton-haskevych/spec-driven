import { join } from "node:path";
import { type PendingInteractiveLaunch } from "../../launch/managed-terminal-state";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSource } from "../identity";
import { prepareClaude } from "./launch";
import { readPickupTurns } from "./pickup-authority-transcript";

export const inviteFile = (common: string, id: string) => join(common, "spec-driven-claude-invite-" + id + ".json");
export const digest = (input: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(input), "hex");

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

