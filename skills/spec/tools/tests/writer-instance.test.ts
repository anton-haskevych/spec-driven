import { expect, test } from "bun:test";
import { renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { socketInstance, writerInstance } from "../runtime/codex/writer-instance";
import { createTree } from "./tree";

test("a stable daemon link cannot conceal a replaced socket", () => {
  const tree = createTree("wi-");
  const target = join(tree.root, "a");
  const endpoint = join(tree.root, "link");
  const next = join(tree.root, "b");
  const first = Bun.serve({ unix: target, fetch: () => new Response() });
  const second = Bun.serve({ unix: next, fetch: () => new Response() });
  try {
    symlinkSync(target, endpoint);
    const before = socketInstance(endpoint);
    expect(socketInstance(endpoint)).toEqual(before);
    expect(before).not.toEqual(socketInstance(target));
    renameSync(next, target);
    expect(socketInstance(endpoint)).not.toEqual(before);
    expect(() => writerInstance(endpoint)).toThrow();
  } finally {
    second.stop(true);
    first.stop(true);
    tree.cleanup();
  }
});

test("only daemon sockets may be reached by a link, writer markers must be regular files", () => {
  const tree = createTree("wi-");
  try {
    const file = tree.write("marker", "writer");
    const link = join(tree.root, "link");
    symlinkSync(file, link);
    const before = writerInstance(file);
    expect(() => socketInstance(file)).toThrow();
    expect(() => socketInstance(link)).toThrow();
    expect(() => writerInstance(link)).toThrow();
    renameSync(file, join(tree.root, "old"));
    expect(() => socketInstance(link)).toThrow();
    expect(writerInstance(tree.write("marker", "writer"))).not.toEqual(before);
  } finally { tree.cleanup(); }
});
