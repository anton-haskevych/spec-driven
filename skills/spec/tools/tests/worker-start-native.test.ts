import { expect, test } from "bun:test";
import { checkEmptyRoot, createWorkerRoot, nameWorker, sendWorkerTask, type NativeStart, type WorkerInput } from "../runtime/codex/worker-start-native";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeThread } from "./codex-fixture";

const cwd = "/work/lane";
const title = "alpha execute 1";
const input: WorkerInput = [{ type: "text", text: "execute alpha 1" }, { type: "skill", name: "spec", path: "/plugin/SKILL.md" }];
type Fields = Record<string, unknown>;

function native() {
  const thread: Fields = { ...nativeThread("fresh", cwd).thread, sessionId: "fresh", createdAt: 12, ephemeral: false,
    name: null, turns: [], status: { type: "idle" } };
  const started = { id: "first", status: "inProgress" };
  const state = { turns: [] as Fields[], afterSend: { data: [started] as Fields[], nextCursor: null as string | null }, sent: false };
  const ctx: NativeStart = { source: LOCAL_CODEX, cwd, signal: new AbortController().signal, rpc: { source: LOCAL_CODEX,
    async request(request) {
      const ok = (value: unknown) => ({ ok: true as const, value });
      switch (request.method) {
        case "thread/start": return ok({ cwd: thread.cwd, thread });
        case "thread/read": return ok({ thread });
        case "thread/name/set": thread.name = request.name; return ok({});
        case "turn/start": state.sent = true; thread.status = { type: "active", activeFlags: [] }; return ok({ turn: started });
        case "thread/turns/list": return ok(state.sent ? state.afterSend : { data: state.turns, nextCursor: null });
        case "thread/items/list": return ok({ data: [{ turnId: "first", item: { id: "message", type: "userMessage", content: input } }], nextCursor: null });
      }
    } } };
  const launch = async () => {
    await createWorkerRoot(ctx, []);
    await checkEmptyRoot(ctx, "fresh");
    await nameWorker(ctx, "fresh", title);
    await checkEmptyRoot(ctx, "fresh", title);
    return sendWorkerTask(ctx, "fresh", title, input);
  };
  return { ctx, thread, state, started, launch };
}

test.each<Fields>([
  { parentThreadId: "parent" }, { forkedFromId: "fork" }, { attachedToThreadId: "other" }, { cwd: "/other" },
  { threadSource: "subagent" }, { source: { subAgent: {} } }, { id: " " }, { ephemeral: true },
])("a new thread that is not a fresh root of this folder is never adopted: %j", async change => {
  const f = native();
  Object.assign(f.thread, change);
  await expect(createWorkerRoot(f.ctx, [])).rejects.toThrow("unverified");
});

test("a session that already runs cannot become the new worker", async () => {
  const f = native();
  await expect(createWorkerRoot(f.ctx, ["fresh"])).rejects.toThrow("unverified");
  expect(await createWorkerRoot(f.ctx, ["another"])).toEqual({ source: LOCAL_CODEX, id: "fresh" });
});

test.each<[string, "legacy" | "paginated", Fields]>([
  ["an earlier turn", "legacy", {}], ["an earlier turn", "paginated", { turns: [{ id: "earlier" }] }],
  ["no history", "paginated", { turns: undefined }], ["another session", "paginated", { sessionId: "other" }],
  ["another history mode", "paginated", { historyMode: "legacy" }], ["another name", "paginated", { name: "beta" }],
  ["work in progress", "paginated", { status: { type: "active", activeFlags: [] } }],
])("a thread that shows %s after it was created gets no task (%s)", async (_, historyMode, change) => {
  const f = native();
  f.thread.historyMode = historyMode;
  await createWorkerRoot(f.ctx, []);
  await checkEmptyRoot(f.ctx, "fresh");
  Object.assign(f.thread, change);
  if (historyMode === "legacy") f.state.turns = [{ id: "earlier" }];
  await expect(checkEmptyRoot(f.ctx, "fresh")).rejects.toThrow("unverified");
});

test("a launch counts as confirmed only while its own turn is the only one", async () => {
  expect(await native().launch()).toBe("first");
  const other = { id: "other", status: "completed" };
  for (const reply of [{ data: [other] }, { data: [other, { id: "first", status: "inProgress" }] }, { nextCursor: "more" }]) {
    const f = native();
    Object.assign(f.state.afterSend, reply);
    await expect(f.launch(), JSON.stringify(reply)).rejects.toThrow("unverified");
  }
});
