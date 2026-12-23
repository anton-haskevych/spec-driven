import { systemAsyncRunner } from "../../core/run";
import type { HostReading, KnownWorker, WorkerHost } from "../worker-host";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import { codexReadings, unreadWorker } from "./worker-status";

async function readCodexWorkers(known: readonly KnownWorker[]): Promise<HostReading[]> {
  const unread = (reason: string) => known.map(({ id }) => unreadWorker(id, "cannot reach Codex: " + reason));
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return unread(daemon.reason);
  const connection = await connectPickup(daemon.value.socketPath);
  if (!connection.ok) return unread(connection.reason);
  try {
    return await codexReadings(connection.value, known);
  } finally { connection.value.close(); }
}

export const codexHost: WorkerHost = { name: "codex", list: readCodexWorkers };
