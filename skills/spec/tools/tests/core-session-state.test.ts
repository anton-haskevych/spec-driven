import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionStateFile, writeAtomically } from "../core/session-state";

describe("sessionStateFile", () => {
  test("names one file per kind and session in the given folder, json by default", () => {
    expect(sessionStateFile("plan", "s1", { dir: "/tmp/x" })).toBe("/tmp/x/spec-driven-plan-s1.json");
    expect(sessionStateFile("recall", "s1", { dir: "/tmp/x", ext: "txt" })).toBe("/tmp/x/spec-driven-recall-s1.txt");
  });

  test("a session id can't climb out of the folder", () => {
    expect(sessionStateFile("budget", "../../etc/a b", { dir: "/tmp/x" })).toBe("/tmp/x/spec-driven-budget-etcab.json");
  });
});

describe("writeAtomically", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "spec-session-state-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("replaces the file whole and leaves no scratch file behind", () => {
    const file = join(dir, "state.json");
    writeAtomically(file, "one");
    writeAtomically(file, "two");
    expect(readFileSync(file, "utf8")).toBe("two");
    expect(readdirSync(dir)).toEqual(["state.json"]);
  });
});
