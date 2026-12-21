import type { ProbeRpc } from "./probe-rpc";

const stages = new Map([
  ["thread/loaded/list", "discovery"], ["thread/read", "metadata"], ["thread/list", "history"],
  ["thread/turns/list", "history"], ["thread/items/list", "history"], ["thread/resume", "attachment"],
  ["turn/start", "start"], ["turn/steer", "steer"],
]);

function category(reason: string) {
  if (reason.includes("active writer")) return "active writer";
  if (reason.includes("timed out")) return "timeout";
  if (/closed|disconnect|socket/.test(reason)) return "connection lost";
  return "request failed";
}

export function workerRpc(rpc: ProbeRpc, discovery = false): ProbeRpc {
  return {
    close: () => rpc.close(),
    async request(method, params, accepted) {
      const stage = stages.get(method);
      if (!stage) return rpc.request(method, params, accepted);
      const start = performance.now();
      const result = await rpc.request(method, params, accepted).catch(() => ({ ok: false as const, reason: "" }));
      if (result.ok) return result;
      const elapsed = Math.round(performance.now() - start);
      const reason = (discovery ? "discovery" : stage) + " · " + method + " · " + elapsed + " ms · " + category(result.reason);
      if (discovery) throw Error(reason + ". Inventory incomplete. Preserve reservations.");
      return { ok: false, reason };
    },
  };
}
