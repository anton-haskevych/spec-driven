import { expect, test } from "bun:test";
import { join } from "node:path";
import { launchPickup, verifyPickup } from "../runtime/codex/pickup-native";
import { pendingPickup, reservePickup, type Pickup } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";
import { receiverArgs, withReviewReceiver } from "./review-receiver";
import { createTree } from "./tree";

test("only thread creation carries private review routing, and the native first turn remains canonical", async () => {
  const tree = createTree();
  try {
    const cwd = tree.root;
    const file = join(cwd, "spec-driven-pickup.json");
    const p: Pickup = { schema: 2, mode: "review", cwd, original: "/original", head: "a".repeat(40),
      outgoing: "author", root: "/isolated/package", revision: "sha256:" + "b".repeat(64), spec: "cart" };
    const args = ["/isolated", "/tmp/controller socket", p.revision, p.original, p.spec];
    const turn = { id: "first", status: "inProgress" };
    const reviewer = nativeThread("fresh", cwd);
    let creation: Record<string, unknown> = {};
    let content: unknown;
    const rpc: ProbeRpc = {
      close() {},
      async request(method, params) {
        switch (method) {
          case "thread/start": creation = params; return { ok: true, value: { cwd, ...reviewer } };
          case "turn/start": content = params.input; return { ok: true, value: { turn } };
          case "thread/read": return { ok: true, value: reviewer };
          case "thread/turns/list": return { ok: true, value: { data: [turn] } };
          case "thread/items/list": return { ok: true, value: { data: [{ turnId: turn.id, item: { type: "userMessage", content } }] } };
          default: throw Error(method);
        }
      },
    };
    expect(reservePickup(file, p)).toBeTrue();
    const sent = await launchPickup(withReviewReceiver(rpc, args), file, p, async () => ({ ok: true, value: true }));
    expect(sent.ok).toBeTrue();
    expect(creation).toEqual({ cwd, developerInstructions: expect.any(String) });
    const instructions = String(creation.developerInstructions);
    const token = /review-live\.ts --receiver ([\w-]+)/.exec(instructions)?.[1];
    if (!token) throw Error("Missing private receiver");
    expect(receiverArgs(token)).toEqual(args);
    expect(instructions).not.toContain(args[1]!);
    expect(JSON.stringify(content)).not.toContain(token);
    expect(await verifyPickup(rpc, pendingPickup(file)!, "orient")).toEqual({ ok: true, value: turn.id });
  } finally { tree.cleanup(); }
});
