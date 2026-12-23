import { isRecord } from "../../core/frontmatter";
import type { KnownWorker } from "../worker-host";
import { callingDesktop } from "./desktop-caller";
import { checkAssignment, workerThread, type assignmentTurns } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { desktopDelivery } from "./worker-observe";

export function handoffOperation(args: string[], spec: string, phase: string) {
  const [command, action, name, id, flag] = args;
  switch (command) {
    case "context": return action === "execute" && name === spec && id === phase && args.length === 4;
    case "phase": return action === "note" && name === spec && id === phase && flag === "--file" && args.length === 6;
    case "claim": return action === "release" && name === spec && id === phase &&
      (args.length === 4 || (args.length === 5 && flag === "--continue"));
    case "session": return action === "end" && args.length === 2;
    case "join": return action === spec && name === "--tidy" && args.length === 3;
    case "merge-back": return action === spec && (args.length === 2 || (name === "--push" && args.length === 3));
    case "close-check": case "doctor": case "publish-docs": return action === spec && args.length === 2;
    case "push": case "settings": return args.length === 1;
    case "gates": case "playbooks": return true;
    default: return false;
  }
}

export async function firstInput(rpc: ProbeRpc, threadId: string, turnId: string) {
  const page = await rpc.request("thread/items/list", { threadId, turnId, limit: 1, sortDirection: "asc" });
  if (!page.ok) throw Error(page.reason);
  const data = isRecord(page.value) && page.value.data;
  const row = Array.isArray(data) && data.length === 1 && data[0];
  if (!isRecord(row) || row.turnId !== turnId || !isRecord(row.item)) throw Error("Missing worker turn input");
  return row.item;
}

// The thread, once its first message proves that it is this assignment.
export async function assignedThread(rpc: ProbeRpc, worker: KnownWorker) {
  const { assignment } = worker;
  if (!assignment) throw Error("Missing original worker assignment");
  const thread = await workerThread(rpc, worker);
  const original = await firstInput(rpc, thread.id, assignment.firstTurn);
  if (original.type !== "userMessage") throw Error("Missing original worker assignment");
  checkAssignment(original.content, assignment);
  return thread;
}

export async function handoffCaller(rpc: ProbeRpc, worker: KnownWorker, [latest]: Awaited<ReturnType<typeof assignmentTurns>>,
  desktop = callingDesktop) {
  if (latest.id === worker.assignment?.firstTurn) throw Error("Handoff recovery requires a continuation of the original execution");
  const { id, cwd, status } = await assignedThread(rpc, worker);
  const input = await firstInput(rpc, id, latest.id);
  if (input.type !== "userMessage" && !desktopDelivery(input)) throw Error("Unverified worker continuation");
  if (latest.status === "inProgress" && status === "active") return;
  if (latest.unfinished && status === "notLoaded") {
    const caller = await desktop(rpc, id, cwd, new Date().toISOString());
    if (caller) return caller;
  }
  throw Error("Resume handoff in the client that owns this worker");
}
