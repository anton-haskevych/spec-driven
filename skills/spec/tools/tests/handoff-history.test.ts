import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, linkSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handoffHistory } from "../runtime/handoff-history";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("handoff-history-"); });
afterEach(() => tree.cleanup());

function fixture(sender: "installed" | "claude" = "installed") {
  const common = realpathSync(tree.root);
  const entry = "entry-" + "a".repeat(64) + ".json";
  const files = [entry, entry + ".success", entry + "." + sender, entry + ".handoff",
    "release-" + "b".repeat(64) + ".json", "handoff-intents/" + "c".repeat(64) + ".json"];
  const paths = files.map((name, i) => tree.write(join("spec-board", name), "saved " + i));
  chmodSync(join(common, "spec-board/handoff-intents"), 0o700);
  const history = handoffHistory(common);
  if (!history) throw Error("missing handoff");
  const archive = join(common, "spec-driven-handoff-history", history.key + ".json");
  const snapshot = () => paths.map(file => readFileSync(file, "utf8"));
  return { common, paths, files, history, archive, snapshot };
}

test.each(["installed", "claude"] as const)("%s receipts survive a failed transition and retry against the exact archive", sender => {
  const { history, archive, snapshot, files, paths } = fixture(sender);
  const before = snapshot();
  expect(history.retire(() => true, () => false)).toBeFalse();
  expect(snapshot()).toEqual(before);
  expect(JSON.parse(readFileSync(archive, "utf8"))).toEqual({ schema: 1, receipts: files.map((name, i) => ({ name, text: before[i] })) });
  expect(history.retire(() => true, () => true)).toBeTrue();
  expect(paths.some(file => existsSync(file))).toBeFalse();
});

test.each([".installed", ".ticks", ".claude-note", ".unknown"])("Claude recovery refuses an extra %s receipt", suffix => {
  const { common, paths, archive } = fixture("claude");
  writeFileSync(paths[0]! + suffix, "extra");
  expect(() => handoffHistory(common)).toThrow();
  expect(existsSync(archive)).toBeFalse();
});

test("Claude recovery requires the active orientation, even with a prior archive", () => {
  const { common, paths, history, archive } = fixture("claude");
  expect(history.retire(() => true, () => false)).toBeFalse();
  expect(existsSync(archive)).toBeTrue();
  unlinkSync(paths[2]!);
  expect(() => handoffHistory(common)).toThrow();
});

test("archive collisions and changed receipts never replace the active evidence", () => {
  const { history, archive, snapshot, paths } = fixture();
  expect(history.retire(() => true, () => {
    writeFileSync(paths[0]!, "other handoff");
    return false;
  })).toBeFalse();
  expect(snapshot()[0]).toBe("other handoff");
  writeFileSync(paths[0]!, "saved 0");
  writeFileSync(archive, "unknown");
  expect(history.retire(() => true, () => true)).toBeFalse();
  expect(history.intact()).toBeTrue();
  expect(readFileSync(archive, "utf8")).toBe("unknown");
});

test.each(["missing", "multiple", "link", "symlink"])("refuses %s receipt evidence before archival", change => {
  const { common, paths, archive } = fixture();
  if (change === "missing") unlinkSync(paths[0]!);
  if (change === "multiple") tree.write("spec-board/handoff-intents/another", "unknown");
  if (change === "link") linkSync(paths[0]!, join(common, "copy"));
  if (change === "symlink") { unlinkSync(paths[0]!); symlinkSync(paths[1]!, paths[0]!); }
  expect(() => handoffHistory(common)).toThrow();
  expect(existsSync(archive)).toBeFalse();
});
