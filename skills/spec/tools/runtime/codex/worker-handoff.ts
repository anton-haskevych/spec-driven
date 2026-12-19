import { isRecord } from "../../core/frontmatter";
import { workerTitle } from "../../crew/ordinary-capacity";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { nativeRoot } from "./decode";
import { callingDesktop } from "./desktop-caller";
import { checkAssignment, type assignmentTurns } from "./ordinary-history";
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

async function firstInput(rpc: ProbeRpc, threadId: string, turnId: string) {
  const page = await rpc.request("thread/items/list", { threadId, turnId, limit: 1, sortDirection: "asc" });
  const data = page.ok && isRecord(page.value) && page.value.data;
  const row = Array.isArray(data) && data.length === 1 && data[0];
  if (!isRecord(row) || row.turnId !== turnId || !isRecord(row.item)) throw Error("Missing worker turn input");
  return row.item;
}

export async function assignedThread(rpc: ProbeRpc, handle: WorkerHandle) {
  const { session: { id }, reservation: r } = handle;
  if (!r.checkout?.bootstrap || r.target.kind !== "execute") throw Error("Missing original execution binding");
  const read = await rpc.request("thread/read", { threadId: id, includeTurns: false });
  const thread = read.ok && isRecord(read.value) && read.value.thread;
  const name = workerTitle(r.target);
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== id || thread.name !== name || thread.cwd !== r.cwd || !isRecord(thread.status))
    throw Error("Original worker identity changed");
  const original = await firstInput(rpc, id, handle.turn);
  if (original.type !== "userMessage") throw Error("Missing original worker assignment");
  // The stored bootstrap binds the exact request, original package and skill
  // path to this thread. Recovery runs only code from the current installation.
  checkAssignment(original.content, handle);
  return thread.status.type;
}

export async function handoffCaller(rpc: ProbeRpc, handle: WorkerHandle, turns: Awaited<ReturnType<typeof assignmentTurns>>,
  desktop = callingDesktop) {
  const { session: { id }, reservation: r } = handle;
  const latest = turns[0];
  if (!latest || latest.id === handle.turn) throw Error("Handoff recovery requires a continuation of the original execution");
  const status = await assignedThread(rpc, handle);
  const input = await firstInput(rpc, id, latest.id);
  if (input.type !== "userMessage" && !desktopDelivery(input)) throw Error("Unverified worker continuation");
  if (latest.status === "inProgress" && status === "active") return;
  if (latest.unfinished && status === "notLoaded") {
    const caller = await desktop(rpc, id, r.cwd, new Date().toISOString());
    if (caller) return caller;
  }
  throw Error("Resume handoff in the client that owns this worker");
}
