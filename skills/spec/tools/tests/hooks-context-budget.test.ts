import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionStateFile } from "../core/session-state";
import { budgetResponse, budgetLine, FRESH, sessionBudgetMemory, type BudgetMemory, type BudgetState } from "../hooks/context-budget";
import { toolResult } from "./transcript-lines";

const HOOK = join(import.meta.dir, "..", "hooks", "after-step.ts");

function memoryOf(start: BudgetState = FRESH): BudgetMemory & { now: BudgetState } {
  const memory = { now: start, read: () => memory.now, write: (next: BudgetState) => void (memory.now = next) };
  return memory;
}

function saidOverSteps(sizes: (number | undefined)[]): (string | undefined)[] {
  let state = FRESH;
  return sizes.map((tokens) => {
    const { output, next } = budgetResponse(tokens, state);
    if (next) state = next;
    return output;
  });
}

// An assistant line as Claude Code 2.x writes it (content cut, ids made up).
function realAssistantLine(read: number): string {
  return JSON.stringify({
    parentUuid: "d1ac000a-81ac-4178-9cf9-8c60372123ac",
    isSidechain: false,
    message: {
      model: "claude-opus-5-5",
      id: "msg_011ChWZJjSGpEHuJrnJcHDi7",
      type: "message",
      role: "assistant",
      content: [{ type: "tool_use", id: "toolu_01", name: "Bash", input: { command: "ls" } }],
      stop_reason: "tool_use",
      usage: {
        input_tokens: 2,
        cache_creation_input_tokens: 2661,
        cache_read_input_tokens: read,
        output_tokens: 1258,
        service_tier: "standard",
        cache_creation: { ephemeral_1h_input_tokens: 2661, ephemeral_5m_input_tokens: 0 },
        iterations: [{ input_tokens: 2, output_tokens: 1258, cache_read_input_tokens: read, cache_creation_input_tokens: 2661, type: "message" }],
      },
    },
    type: "assistant",
    uuid: "5c0e8f9e-0000-4000-8000-000000000000",
    timestamp: "2026-11-28T20:00:00.000Z",
  });
}

describe("budgetResponse", () => {
  test("silent under 500K and when no usage was found", () => {
    expect(saidOverSteps([undefined, 10_000, 499_999])).toEqual([undefined, undefined, undefined]);
  });

  test("warns once from 500K, tagged so the text greps to this hook", () => {
    const said = saidOverSteps([510_000, 520_000, 690_000]);
    expect(said[0]).toStartWith("spec-driven context: ~510K");
    expect(said[0]).toContain("/spec handoff");
    expect(said.slice(1)).toEqual([undefined, undefined]);
  });

  test("from 700K it says so at the first step, then every 8th, numbering the reminders", () => {
    const said = saidOverSteps([700_000, ...Array.from({ length: 8 }, () => 710_000), 720_000]);
    expect(said[0]).toContain("~700K tokens, past the 700K hand-off line");
    expect(said[0]).not.toContain("reminder");
    expect(said.slice(1, 8).every((line) => line === undefined)).toBe(true);
    expect(said[8]).toContain("~710K");
    expect(said[8]).toContain("(reminder 2)");
    expect(said[9]).toBeUndefined();
  });

  test("both lines tell the overseer to rotate and a session already handing off to carry on", () => {
    const [warn] = saidOverSteps([500_000]);
    const [handoff] = saidOverSteps([700_000]);
    for (const line of [warn, handoff]) {
      expect(line).toContain("Overseer: rotate instead");
      expect(line).toContain("Already handing off: carry on");
    }
    expect(handoff).not.toBe(warn);
  });

  test("back under 500K the memory resets, so a refill after /compact warns again", () => {
    expect(saidOverSteps([520_000, 120_000, 530_000]).map(Boolean)).toEqual([true, false, true]);
  });

  test("nothing is written while nothing changes", () => {
    expect(budgetResponse(100_000, FRESH).next).toBeUndefined();
    expect(budgetResponse(600_000, { ...FRESH, warned: true }).next).toBeUndefined();
  });
});

describe("budgetLine", () => {
  const payload = { session_id: "s1", transcript_path: "/t.jsonl", tool_name: "Bash" };

  test("silent for a subagent, and with no session or transcript, without reading either", () => {
    const touched: string[] = [];
    const memoryFor = (id: string) => (touched.push(id), memoryOf());
    const tokensOf = (path: string) => (touched.push(path), 800_000);
    expect(budgetLine({ ...payload, agent_id: "a1" }, memoryFor, tokensOf)).toBeUndefined();
    expect(budgetLine({ tool_name: "Bash", transcript_path: "/t.jsonl" }, memoryFor, tokensOf)).toBeUndefined();
    expect(budgetLine({ session_id: "s1" }, memoryFor, tokensOf)).toBeUndefined();
    expect(budgetLine("nope", memoryFor, tokensOf)).toBeUndefined();
    expect(touched).toEqual([]);
  });

  test("remembers the warning in the session's memory", () => {
    const memory = memoryOf();
    budgetLine(payload, () => memory, () => 520_000);
    expect(memory.now.warned).toBe(true);
    expect(budgetLine(payload, () => memory, () => 530_000)).toBeUndefined();
  });
});

describe("the hook script", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "spec-budget-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const runHook = (payload: object) =>
    Bun.spawnSync(["bun", HOOK], { stdin: Buffer.from(JSON.stringify(payload)), env: { ...process.env, TMPDIR: dir } });

  test("reads a real transcript line from stdin's payload and answers once", () => {
    const transcript = join(dir, "s1.jsonl");
    writeFileSync(transcript, [realAssistantLine(700_000), toolResult()].join("\n"));
    const payload = { session_id: "s1", transcript_path: transcript, tool_name: "Bash", hook_event_name: "PostToolBatch" };

    const first = runHook(payload);
    expect(first.exitCode).toBe(0);
    expect(JSON.parse(first.stdout.toString())).toMatchObject({ hookSpecificOutput: { hookEventName: "PostToolBatch" } });
    expect(first.stdout.toString()).toContain("~703K tokens, past the 700K hand-off line");
    expect(runHook(payload).stdout.toString()).toBe("");
  });

  test("a bad payload or a missing transcript is silent and exits 0", () => {
    for (const payload of [{}, { session_id: "s1", transcript_path: join(dir, "gone.jsonl") }]) {
      const result = runHook(payload);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toBe("");
    }
  });
});

describe("sessionBudgetMemory", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "spec-budget-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("a missing or unreadable file reads fresh; a write reads back, per session", () => {
    expect(sessionBudgetMemory("s1", dir).read()).toEqual(FRESH);
    writeFileSync(sessionStateFile("context-budget", "s1", { dir }), "{broken");
    expect(sessionBudgetMemory("s1", dir).read()).toEqual(FRESH);
    sessionBudgetMemory("s1", dir).write({ warned: true, stepsOver: 3 });
    expect(sessionBudgetMemory("s1", dir).read()).toEqual({ warned: true, stepsOver: 3 });
    expect(sessionBudgetMemory("s2", dir).read()).toEqual(FRESH);
  });
});
