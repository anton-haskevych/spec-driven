import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastTurnText } from "../sessions/transcript";
import { line, prompt, said, toolResult, toolUse } from "./transcript-lines";


describe("the last turn of a transcript", () => {
  const home = mkdtempSync(join(tmpdir(), "transcript-"));
  afterAll(() => rmSync(home, { recursive: true, force: true }));
  const lastTurn = (jsonl: string) => {
    mkdirSync(join(home, "projects/lane"), { recursive: true });
    writeFileSync(join(home, "projects/lane/one.jsonl"), jsonl);
    return lastTurnText(home, "one");
  };

  test("joins the assistant text after the last prompt, across tool rounds", () => {
    const reply = line({ type: "assistant", message: { content: [
      { type: "text", text: "First" }, { type: "tool_use" }, { type: "text", text: "Second" },
    ] } });
    const turns = [said("old turn"), prompt("go"), reply, toolUse(), toolResult(), "{broken", said("Last")];
    expect(lastTurn(turns.join("\n") + "\n")).toBe("First\nSecond\nLast");
    expect(lastTurn([...turns, prompt("next"), toolResult()].join("\n"))).toBe("");
    expect(lastTurn([reply, said("Last")].join("\n"))).toBe("First\nSecond\nLast");
  });

  test("system, attachment and unreadable lines are skipped", () => {
    const jsonl = [prompt("go"), "{not json", line({ type: "system", content: "x" }), line({ type: "attachment" }), said("done")].join("\n");
    expect(lastTurn(jsonl)).toBe("done");
  });

  test("a prompt given as text blocks starts a turn too", () => {
    const blocks = line({ type: "user", message: { role: "user", content: [{ type: "text", text: "go" }] } });
    expect(lastTurn([said("before"), blocks, said("after")].join("\n"))).toBe("after");
  });
});

describe("lastTurnText", () => {
  let home: string | undefined;
  afterEach(() => home && rmSync(home, { recursive: true, force: true }));

  test("finds the session's transcript under any project folder", () => {
    home = mkdtempSync(join(tmpdir(), "transcript-"));
    mkdirSync(join(home, "projects", "-trees-checkout-pr-a"), { recursive: true });
    writeFileSync(join(home, "projects", "-trees-checkout-pr-a", "f1a579ba-1.jsonl"), [prompt("go"), said("Handed off.")].join("\n"));
    expect(lastTurnText(home, "f1a579ba-1")).toBe("Handed off.");
    expect(lastTurnText(home, "f1a579ba")).toBe("Handed off.");
  });

  test("no transcript, or no projects folder, is undefined", () => {
    home = mkdtempSync(join(tmpdir(), "transcript-"));
    expect(lastTurnText(home, "f1a579ba-1")).toBeUndefined();
    mkdirSync(join(home, "projects", "x"), { recursive: true });
    expect(lastTurnText(home, "f1a579ba-1")).toBeUndefined();
  });
});
