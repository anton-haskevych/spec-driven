import { systemAsyncRunner } from "../../core/run";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { stoppedWorkers } from "./native-crew";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";

export async function readStoppedWorkers(handles: WorkerHandle[]) {
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return [];
  const connection = await connectPickup(daemon.value.socketPath);
  if (!connection.ok) return [];
  try {
    return await stoppedWorkers(connection.value, handles);
  } finally { connection.value.close(); }
}
