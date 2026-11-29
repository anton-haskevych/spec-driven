import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileTail, lastContextTokens, type TailReader } from "../sessions/usage";
import { line, prompt, reply, toolResult } from "./transcript-lines";

// Reads the string's last `bytes` the way fileTail reads a file.
function tailOf(jsonl: string, reads: number[] = []): TailReader {
  const bytes = Buffer.from(jsonl);
  return (size) => {
    reads.push(size);
    const start = Math.max(0, bytes.length - size);
    return { text: bytes.subarray(start).toString("utf8"), whole: start === 0 };
  };
}

describe("lastContextTokens", () => {
  test("adds input, cache creation and cache reads of the last assistant line", () => {
    const jsonl = [prompt("go"), reply("m1", { input: 1, created: 10, read: 100 }), toolResult(), reply("m2", { input: 2, created: 20, read: 500_000 })].join("\n");
    expect(lastContextTokens(tailOf(jsonl))).toBe(500_022);
  });

  test("one message repeated over several lines counts once", () => {
    const usage = { input: 4, created: 4_000, read: 140_000 };
    const jsonl = [reply("m1", usage), reply("m1", usage), reply("m1", usage)].join("\n");
    expect(lastContextTokens(tailOf(jsonl))).toBe(144_004);
  });

  test("zero-usage synthetic lines and sidechain lines are skipped", () => {
    const jsonl = [reply("m1", { read: 600_000 }), reply("synthetic", {}), reply("m2", { read: 9 }, { isSidechain: true }), toolResult()].join("\n");
    expect(lastContextTokens(tailOf(jsonl))).toBe(600_000);
  });

  test("a last line over 256 KB reads a larger tail instead of a cut line", () => {
    const screenshot = toolResult("x".repeat(300 * 1024));
    const reads: number[] = [];
    const jsonl = [reply("m1", { read: 700_000 }), screenshot].join("\n");
    expect(lastContextTokens(tailOf(jsonl, reads))).toBe(700_000);
    expect(reads).toEqual([256 * 1024, 1024 * 1024]);
  });

  test("the first, cut line of a chunk is never parsed", () => {
    const usageLine = reply("m1", { read: 123 });
    const filler = toolResult("y".repeat(256 * 1024 - usageLine.length + 20));
    // The 256 KB tail starts inside usageLine's last 20 bytes: unparseable, so the 1 MB read finds the whole line.
    const reads: number[] = [];
    expect(lastContextTokens(tailOf([usageLine, filler].join("\n"), reads))).toBe(123);
    expect(reads.length).toBe(2);
  });

  test("no usage anywhere, or an empty transcript, is undefined", () => {
    expect(lastContextTokens(tailOf([prompt("go"), toolResult(), line({ type: "system" })].join("\n")))).toBeUndefined();
    expect(lastContextTokens(tailOf(""))).toBeUndefined();
  });
});

describe("fileTail", () => {
  let dir: string | undefined;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  test("reads the file's last bytes and says when that is the whole file", () => {
    dir = mkdtempSync(join(tmpdir(), "usage-"));
    const file = join(dir, "t.jsonl");
    writeFileSync(file, "abcdef");
    expect(fileTail(file)(3)).toEqual({ text: "def", whole: false });
    expect(fileTail(file)(100)).toEqual({ text: "abcdef", whole: true });
  });
});
