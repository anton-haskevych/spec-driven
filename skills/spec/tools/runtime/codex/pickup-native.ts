import { homedir } from "node:os";
import { join } from "node:path";
import { connectProbeRpc } from "./probe-rpc";

export function connectPickup(socketPath: string, observe: Parameters<typeof connectProbeRpc>[1] = () => {}, disconnected?: () => void) {
  return connectProbeRpc({
    url: "ws+unix://" + socketPath, expectedHome: join(homedir(), ".codex"), timeoutMs: 15_000, experimentalApi: true,
  }, observe, disconnected);
}

