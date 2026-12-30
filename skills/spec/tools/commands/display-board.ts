import { readHolder } from "../claims/read-holder";
import { hostname } from "node:os";
import { boardMe, loadRuntimeBoardInputs } from "../board/load";
import type { Board } from "../board/model";
import { buildRuntimeBoard } from "../board/runtime-board";
import { readOriginClaims } from "../claims/remote-read";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { claudeSessionReader } from "../runtime/claude/sessions";
import { loadLiveSessions } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { CLAUDE_CODE_SOURCE, ownSession, ownSessionId } from "../sessions/own";
import type { BoardArgs, BoardDeps } from "./board";

export async function displayBoard(projectDir: string, request: Pick<BoardArgs, "local" | "who">, deps: BoardDeps): Promise<Result<Board>> {
  const { runner, now } = deps;
  const inputs = await loadRuntimeBoardInputs(projectDir, { ...request, turnsLater: true }, displayRunners(projectDir, deps, request.local), now);
  if (!inputs.ok) return inputs;
  const board = buildRuntimeBoard(inputs.value, now, boardMe(projectDir, runner), ownSession(deps.env), request.who);
  return { ok: true, value: board };
}

export function displayRunners(projectDir: string, deps: Omit<BoardDeps, "now">, local = false) {
  const { runner, asyncRunner, claudeHome } = deps;
  const git = gitAt(projectDir, runner);
  const remote = !local && git.out(["remote", "get-url", "origin"]).ok ? {
    holder: readHolder(git, hostname()), legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner),
  } : undefined;
  return {
    runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE, remote,
    readers: local ? [] : [
      claudeSessionReader(CLAUDE_CODE_SOURCE, () => loadLiveSessions(claudeHome, psProcStarts(runner), ownSessionId(deps.env))),
      ...deps.codexReader ? [deps.codexReader] : [],
    ],
  };
}
