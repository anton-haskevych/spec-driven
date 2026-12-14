import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { matchesMessage } from "../runtime/codex/interactive-message";
import { missedReviewTurn, reviewInput } from "../runtime/codex/pickup-native";
import { pendingPickup, type Pickup } from "../runtime/codex/pickup-state";
import { reviewSender } from "../runtime/codex/review-launch";
import { interactivePortFixture } from "./interactive-port-fixture";
import { createTree } from "./tree";

const outgoing = "01234567-89ab-cdef-0123-456789abcdef";
const child = "abcdef01-2345-6789-0123-456789abcdef";
const root = "/plugin";
const installation = { root, revision: "sha256:" + "a".repeat(64), version: "2.89.0", source: LOCAL_CODEX,
  skill: root + "/skills/spec/SKILL.md" };

function reservation(cwd: string): Pickup {
  return { schema: 2, mode: "review", spec: "alpha", outgoing, idleChildren: [child], cwd, root, original: "/original",
    head: "c".repeat(40), revision: installation.revision, reviewRoute: "d".repeat(64) };
}

test.each(["author", "idle child", "loaded root", "lost root", "bad reply"])("review launch preserves a single attempt on %s", async kind => {
  const tree = createTree();
  try {
    const p = reservation(tree.root);
    const file = tree.write("receipt", JSON.stringify(p));
    const f = interactivePortFixture(tree.root);
    const prior = "12345678-abcd-1234-abcd-123456789012";
    const id = kind === "author" ? outgoing : kind === "idle child" ? child : kind === "loaded root" ? prior : "fresh";
    const thread = { ...f.thread, id: id.replaceAll("-", "").toUpperCase() };
    f.replies.set("thread/loaded/list", { data: [outgoing, prior], nextCursor: null });
    f.replies.set("thread/start", { cwd: tree.root, thread });
    f.replies.set("thread/read", { thread: { ...thread, name: "alpha review" } });
    f.replies.set("turn/start", {});
    if (kind === "lost root") f.events.lose = "thread/start";
    const connection = await f.native.connect(f.endpoint);
    const send = reviewSender(f.endpoint, installation, () => true);
    const result = await send(connection.value, file, p, async () => ({ ok: true, value: true }));
    expect(result.ok).toBeFalse();
    const saved = pendingPickup(file)!;
    if (kind === "bad reply") {
      expect(saved.reviewAck).toBeNull();
      expect(await missedReviewTurn(connection.value, saved)).toBeUndefined();
    } else {
      expect(f.calls.map(c => c.method)).toEqual(["thread/loaded/list", "thread/start"]);
      expect(saved.successor).toBeUndefined();
    }
    expect(saved.reviewTurn).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("routed pickup pins the message, exact skill and turn without weakening text-only decisions", () => {
  const tree = createTree();
  try {
    const pickup = { ...reservation(tree.root), successor: "reviewer", reviewTurn: "turn", reviewMessage: "message" };
    const [text, skill] = reviewInput(pickup);
    expect(matchesMessage([{ ...text, textElements: [] }, skill], [text, skill])).toBeTrue();
    for (const wrong of [[text], [text, { ...skill, path: "/other" }], [{ ...text, text_elements: [1] }, skill]])
      expect(matchesMessage(wrong, [text, skill])).toBeFalse();
    for (const change of [{ reviewAck: null }, { reviewAck: "another" }, { reviewRoute: "bad" }, { reviewMessage: undefined }]) {
      const file = tree.write("receipt", JSON.stringify({ ...pickup, ...change }));
      expect(() => pendingPickup(file)).toThrow("invalid local pickup receipt");
    }
  } finally { tree.cleanup(); }
});
