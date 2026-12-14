import { nativeThread } from "./codex-fixture";

export function reviewReceipt(cwd: string) {
  const profile = { model: "fixture-model", reasoningEffort: "high" };
  const root = { ...nativeThread("reviewer", cwd).thread, ...profile, ephemeral: false };
  const start = { thread: { ...root, turns: [] }, cwd, ...profile, approvalPolicy: "on-request", sandbox: { type: "readOnly" } };
  const turn = { id: "review", status: "completed", itemsView: "full" };
  const spawn = { type: "collabAgentToolCall", tool: "spawnAgent", senderThreadId: root.id, receiverThreadIds: ["child"],
    status: "completed", model: null, reasoningEffort: null, prompt: "Review this project read-only." };
  const message = { type: "agentMessage", phase: "final_answer", text: "The two tasks have a dependency." };
  const owner = { thread: { ...root, turns: [{ ...turn, items: [spawn, message] }] } };
  const child = { thread: { ...nativeThread("child", cwd, root.id).thread, ...profile, turns: [{ ...turn, id: "answer", items: [message] }] } };
  return { start, owner, child };
}

export function activityReview(cwd: string) {
  const base = reviewReceipt(cwd);
  const parent = base.owner.thread.id;
  const child = base.child.thread.id;
  const agentPath = "/root/reviewer";
  const turn = "review";
  const input = [{ type: "text", text: "Delegate an independent read-only review with no tools." }];
  const message = { id: "request", type: "userMessage", content: [{ ...input[0], text_elements: [] }] };
  const event = { type: "subAgentActivity", agentThreadId: child, agentPath };
  const profile = { model: base.start.model, reasoningEffort: base.start.reasoningEffort };
  const started = { ...event, id: "a", kind: "started", ...profile };
  const completed = { ...event, id: "b", kind: "completed", model: null, reasoningEffort: null };
  const wait = { id: "wait", type: "collabAgentToolCall", tool: "wait", status: "completed",
    senderThreadId: parent, receiverThreadIds: [], agentsStates: {} };
  const final = { type: "agentMessage", id: "report", text: "Reviewed.", phase: "final_answer" };
  const common = { status: "completed", itemsView: "full", error: null, rootTurnId: turn };
  const ownerTurn = { ...common, id: turn, items: [message, started, completed, wait, final] };
  const childTurn = { ...common, id: "answer", items: [{ type: "reasoning", id: "reason" }, final] };
  const spawn = { parent_thread_id: parent, agent_path: agentPath, depth: 1 };
  const start = { ...base.start, thread: { ...base.start.thread, sessionId: parent } };
  const owner = { thread: { ...base.owner.thread, sessionId: parent, turns: [ownerTurn] } };
  const helper = { ...base.child.thread, ephemeral: false, sessionId: parent, turns: [childTurn],
    source: { subAgent: { thread_spawn: spawn } } };
  const ack = { turn: { id: turn, rootTurnId: turn, status: "inProgress" } };
  return { review: { start, owner, child: { thread: helper }, input, ack }, started, completed, ownerTurn, childTurn, spawn };
}

export function helperEvents(root: string, ids: string[]) {
  const events = ids.map(agentThreadId => ({ type: "subAgentActivity", agentThreadId, agentPath: "/root/" + agentThreadId }));
  return [
    ...events.map(event => ({ ...event, id: "start-" + event.agentThreadId, kind: "started", model: "fixture-model", reasoningEffort: "high" })),
    ...events.map(event => ({ ...event, id: "end-" + event.agentThreadId, kind: "completed", model: null, reasoningEffort: null })),
    { type: "collabAgentToolCall", id: "wait", senderThreadId: root, tool: "wait",
      receiverThreadIds: [], agentsStates: {}, status: "completed" },
  ].reverse();
}

export function directChild(id: string, root: string, cwd: string) {
  return { ...nativeThread(id, cwd, root).thread, model: "fixture-model", reasoningEffort: "high",
    source: { subAgent: { thread_spawn: { depth: 1, parent_thread_id: root, agent_path: "/root/" + id } } } };
}
