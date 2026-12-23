import { homedir } from "node:os";
import { join } from "node:path";
import { connectProbeRpc } from "./probe-rpc";

export function connectPickup(socketPath: string, observe: Parameters<typeof connectProbeRpc>[1] = () => {}, disconnected?: () => void, timeoutMs = 15_000) {
  return connectProbeRpc({
    url: "ws+unix://" + socketPath, expectedHome: join(homedir(), ".codex"), timeoutMs, experimentalApi: true,
  }, observe, disconnected);
}

