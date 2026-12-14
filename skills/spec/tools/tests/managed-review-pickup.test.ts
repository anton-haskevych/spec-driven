import { afterEach, beforeEach, expect, test } from "bun:test";
import { nativeThread } from "./codex-fixture";
import { managedResult } from "./managed-review-origin-fixture";
import { observePickup } from "./managed-review-pickup";
import { reviewSocket } from "./managed-review-socket-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let socket: ReturnType<typeof reviewSocket>;
beforeEach(() => {
  tree = createTree("review-rpc-");
  socket = reviewSocket(tree.root);
});
afterEach(async () => {
  await socket.stop();
  tree.cleanup();
});

async function fixture() {
  const f = await managedResult(tree, false, "plan");
  const { reviewer, firstTurn } = f.confirmation;
  const id = reviewer.id;
  const root = f.threads.get(id)!.thread;
  const active = { type: "active", activeFlags: [] };
  root.status = active;
  f.statuses.set(id, "inProgress");
  socket.watch(f.confirmation, f.inputs.reads);
  const after = socket.state.createdAt - 1;
  const ack = { threadId: id, turnId: firstTurn };
  const select = () => observePickup(f.inputs.invitation, after, ack, socket.daemon);
  return { ...f, root, ack, select };
}

test("a matching brief cannot authenticate an older, ephemeral, forked or unloaded receiver", async () => {
  const { root, select } = await fixture();
  socket.state.createdAt--;
  await expect(select()).rejects.toThrow();
  socket.state.createdAt++;
  socket.state.ephemeral = true;
  await expect(select()).rejects.toThrow();
  socket.state.ephemeral = false;
  root.forkedFromId = "earlier";
  await expect(select()).rejects.toThrow();
  root.forkedFromId = null;
  root.status = { type: "notLoaded" };
  await expect(select()).rejects.toThrow();
  expect(socket.methods).not.toContain("turn/start");
});

test("wrong endpoint home, competing checkout, incomplete discovery and mismatched acknowledgements fail closed", async () => {
  const { ack, root, threads, select } = await fixture();
  const home = socket.state.home;
  socket.state.home = tree.root;
  await expect(select()).rejects.toThrow();
  socket.state.home = home;
  socket.state.extra.push(ack.threadId);
  await expect(select()).rejects.toThrow();
  socket.state.extra[0] = "other";
  threads.set("other", nativeThread("other", root.cwd));
  await expect(select()).rejects.toThrow();
  socket.state.extra.pop();
  ack.turnId = "wrong";
  await expect(select()).rejects.toThrow();
  ack.threadId = "other";
  await expect(select()).rejects.toThrow();
});

test("pickup requires the complete first turn and one unannotated invitation", async () => {
  const { rows, select, inputs, ack } = await fixture();
  const first = rows.get(ack.threadId)![0]!.item;
  const original = first.content;
  first.content = [{ type: "text", text: "Review something else." }];
  await expect(select()).rejects.toThrow();
  if (!Array.isArray(original)) throw Error("Expected fixture input");
  first.content = [{ ...original[0], text_elements: ["annotated"] }];
  await expect(select()).rejects.toThrow();
  first.content = original;
  socket.use({ ...inputs.reads, async request(method, params) {
    if (method === "thread/items/list" && params.limit !== 1)
      return { ok: true, value: { data: rows.get(ack.threadId), nextCursor: "partial" } };
    return inputs.reads.request(method, params);
  } });
  await expect(select()).rejects.toThrow();
});

test("one connection pins the original receiver through completion and refuses changed evidence", async () => {
  const { select, confirmation, root, statuses, ack, rows } = await fixture();
  const receiver = await select();
  socket.retain(receiver.close);
  root.status = { type: "idle" };
  statuses.set(ack.threadId, "completed");
  expect(await receiver.confirmed()).toEqual({ ok: true, value: confirmation });
  const first = rows.get(ack.threadId)![0]!.item;
  const original = first.content;
  first.content = [{ type: "text", text: "Rewritten" }];
  expect((await receiver.confirmed()).ok).toBeFalse();
  first.content = original;
  confirmation.firstTurn = "replacement";
  expect((await receiver.confirmed()).ok).toBeFalse();
  confirmation.firstTurn = ack.turnId;
  socket.state.createdAt--;
  expect((await receiver.confirmed()).ok).toBeFalse();
  socket.state.createdAt++;
  receiver.close();
  expect((await receiver.confirmed()).ok).toBeFalse();
  expect(socket.methods.filter(m => m === "initialize")).toHaveLength(1);
});
