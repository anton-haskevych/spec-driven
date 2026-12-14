import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { connectPickup } from "./pickup-native";
import type { PlanningReads } from "./planning-decisions-native";
import { systemAsyncRunner } from "../../core/run";
import { captureRestartCodex } from "./active-capture";
import { installerCatalogs } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import type { InstalledSelectionDeps } from "./installed-selection";
import type { PairedBoardDeps } from "./paired-board";
import { systemBoardWriter } from "./paired-board-writer";
import { localDaemon } from "./probe";
import { socketInstance } from "./writer-instance";

interface BoardHost extends Pick<PairedBoardDeps, "runner" | "env" | "readers"> {
  cwd(): string;
  socket(): string[];
  history?(socket: string[]): Promise<(PlanningReads & { close(): void }) | undefined>;
  capture: typeof captureRestartCodex;
}

export type BoardReaders = Required<InstalledSelectionDeps> & { board: BoardHost };

export async function boardHost(input?: RestartCatalogs | BoardReaders) {
  if (input && "board" in input) {
    const { board, claude, codex, sessions, readProject } = input;
    if (!board?.runner || !board.env || !board.readers || !board.capture || !board.cwd || !board.socket
      || !claude || !codex || !sessions || !readProject) return;
    const catalogs = { claude, codex, sessions, readProject };
    const deps: PairedBoardDeps = {
      runner: board.runner, env: board.env, readers: board.readers, catalogs: () => catalogs,
    };
    return { host: board, catalogs, deps };
  }
  const catalogs = installerCatalogs(input);
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return;
  const host: BoardHost = {
    ...systemBoardWriter, cwd: () => realpathSync(process.cwd()),
    socket: () => socketInstance(daemon.value.socketPath), capture: captureRestartCodex,
    async history(socket) {
      const current = await localDaemon(systemAsyncRunner);
      if (!current.ok || !isDeepStrictEqual(socketInstance(current.value.socketPath), socket)) return;
      const connection = await connectPickup(current.value.socketPath);
      if (connection.ok) return connection.value;
    },
  };
  const deps = catalogs ? { ...systemBoardWriter, catalogs: () => catalogs } : systemBoardWriter;
  return { host, catalogs, deps };
}
