export function nativeThread(id: string, cwd: string, parentThreadId?: string) {
  return { thread: {
    id, cwd, updatedAt: 1794225600, status: { type: "idle" }, parentThreadId: parentThreadId ?? null,
    forkedFromId: parentThreadId ?? null, threadSource: parentThreadId ? "subagent" : "user",
    source: parentThreadId ? { subAgent: { thread_spawn: { parent_thread_id: parentThreadId } } } : "vscode",
  } };
}
