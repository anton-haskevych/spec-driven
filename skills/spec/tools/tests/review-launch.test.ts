import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../runtime/sessions";
import { matchesMessage } from "../runtime/codex/interactive-message";
import { reviewInput } from "../runtime/codex/pickup-native";
import { pendingPickup, type Pickup } from "../runtime/codex/pickup-state";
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
