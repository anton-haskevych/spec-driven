import { isRecord } from "../../core/frontmatter";
import { assignmentDigest } from "./worker-start-native";
import { bootstrapPin, type WorkerHandle } from "../../crew/worker-ownership";
import { matchesMessage } from "./interactive-message";
import { PAGE_SIZE } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { scanWorkerPages, workerToken } from "./worker-pages";

export async function threadTurns(rpc: ProbeRpc, threadId: string) {
  const turns: { id: string; status: string; unfinished: boolean }[] = [];
  await scanWorkerPages(async cursor => {
    const reply = await rpc.request("thread/turns/list", { threadId, limit: PAGE_SIZE,
      sortDirection: "desc", ...(cursor && { cursor }) });
    if (!reply.ok) throw Error("worker turn unavailable: " + reply.reason);
    return reply.value;
  }, PAGE_SIZE, row => {
    const { id, status } = row;
    const ended = status === "failed" || status === "interrupted" || (status === "completed" && row.error == null);
    const running = !turns.length && status === "inProgress" && row.error == null;
    if (!workerToken(id) || (!ended && !running))
      throw Error("Worker turn unverified. Preserve the original assignment.");
    turns.push({ id, status, unfinished: status === "interrupted" && row.completedAt === null });
    return id;
  });
  return turns;
}

export async function assignmentTurns(rpc: ProbeRpc, handle: WorkerHandle) {
  const turns = await threadTurns(rpc, handle.session.id);
  if (turns.at(-1)?.id !== handle.turn)
    throw Error("Worker turn changed. Preserve the original assignment.");
  return turns;
}

export function checkAssignment(content: unknown, { reservation: r, session }: WorkerHandle) {
  const [message, skill] = Array.isArray(content) ? content : [];
  const { spec, kind, id } = r.target;
  const request = [kind, spec, id, ...(r.checkout?.hold ? ["hold"] : [])].join(" ");
  const text = isRecord(message) && message.text;
  const what = kind === "execute" ? "phase" : "PR group";
  if (typeof text !== "string" || !isRecord(skill) || typeof skill.path !== "string"
    || !skill.path.endsWith("/skills/spec/SKILL.md")
    || !matchesMessage(content, [{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }])
    || !text.startsWith("Assigned crew member. Use the ordinary crew section in native-entry.md.\nRequest: " + request
      + "\nExpected package revision: " + r.revision + "\n")
    || text.split("\n")[4] !== "Spec " + spec + " · " + what + " " + id + " · tree " + r.cwd)
    throw Error("original worker assignment changed");
  const digest = assignmentDigest([{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }]);
  if (r.checkout?.bootstrap && r.checkout.bootstrap !== bootstrapPin(r, session, digest))
    throw Error("original worker input changed");
}
