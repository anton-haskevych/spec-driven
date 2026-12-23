import { afterAll, describe, expect, test } from "bun:test";
import { isAlive, probeProcess, readText } from "../core/pid-file";
import { createTree } from "./tree";

describe("pid files", () => {
  const tree = createTree("spec-pid-file-");
  afterAll(() => tree.cleanup());

  test("a running process is alive and a pid nobody has is not", () => {
    expect(isAlive(process.pid)).toBe(true);
    expect(isAlive(99_999_999)).toBe(false);
  });

  test("only ESRCH proves a process gone; an unclear error proves nothing", () => {
    expect(probeProcess(process.pid)).toBe("alive");
    expect(probeProcess(99_999_999)).toBe("gone");
    const failing = (code: string) => () => { throw Object.assign(new Error(code), { code }); };
    for (const [code, state] of [["ESRCH", "gone"], ["EPERM", "alive"], ["EIO", "unknown"]] as const)
      expect(probeProcess(1234, failing(code))).toBe(state);
  });

  test("readText trims and treats missing or empty files as absent", () => {
    expect(readText(tree.write("a.txt", " hello \n"))).toBe("hello");
    expect(readText(tree.write("empty.txt", "\n"))).toBeUndefined();
    expect(readText(`${tree.root}/missing.txt`)).toBeUndefined();
  });

});
