import { expect } from "bun:test";
import { readFileSync, unlinkSync } from "node:fs";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { assignmentCommand, assignmentOutput } from "../runtime/codex/review-assignment";
import type { runAuthorReviewCycle } from "../runtime/codex/author-review-cycle";
import type { Task } from "../runtime/codex/review-entry-native";
import type { Pickup } from "../runtime/codex/pickup-state";
import type { ReviewContext } from "../runtime/codex/review-panel-prompts";
import type { cycleHost } from "./author-review-cycle-host";
import { overridePath, requiredOverride, reviewMarker } from "./review-override";
import type { WorkingCopy } from "./git-repo";

type Host = ReturnType<typeof cycleHost>;

export function readPriorArt(pickup: Pickup, task: Task) {
  const { cwd, root } = pickup;
  const path = requiredOverride(cwd, root);
  const scope = parseJson(task.message.split("\n")[1]!);
  if (!isRecord(scope) || scope.persona !== path || scope.head !== pickup.head) throw Error("Wrong specialist assignment");
  const data = Bun.TOML.parse(readFileSync(scope.persona, "utf8"));
  const instructions = isRecord(data) && data.developer_instructions;
  if (typeof instructions !== "string") throw Error("Missing instructions");
  const marker = instructions.match(/\bcart-base-[a-f0-9]{16}\b/)?.[0];
  expect(marker).toBe(reviewMarker(cwd));
  expect(task.message).not.toContain(reviewMarker(cwd));
  if (!marker) throw Error("Missing review marker");
  return { path, marker };
}

export function recordPriorArt(f: Host, pickup: Pickup, task: Task, context: ReviewContext) {
  const seat = task.task_name;
  const child = "child-" + seat;
  f.executions.set(seat, {
    command: assignmentCommand(pickup, seat, { context }),
    aggregatedOutput: assignmentOutput(pickup, seat, child, task.message),
  });
}

type Review = Awaited<ReturnType<typeof runAuthorReviewCycle>>;
type Replay = () => Promise<Review>;

export async function checkInterrupted(f: Host, next: Replay) {
  const turn = f.turns.get("child-prior_art_reviewer")![0]!;
  turn.status = "interrupted";
  const interrupted = await next();
  expect(interrupted).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[assignment-message]") });
  expect(interrupted).not.toHaveProperty("tasks");
  turn.status = "completed";

  const visible = f.turns.get("child-integration_architect")![0]!;
  const first = visible.items[0]!;
  if (first.type !== "userMessage") return;
  visible.status = "interrupted";
  const failed = await next();
  expect(failed).toMatchObject({ kind: "blocked", reason: expect.stringContaining("integration-architect (failed)") });
  expect(failed).not.toHaveProperty("tasks");
  visible.status = "completed";
  const original = first.content;
  first.content = [{ type: "text", text: "Extra instructions." }];
  expect(await next()).toMatchObject({ kind: "blocked", reason: expect.stringContaining("[assignment-prompt]") });
  first.content = original;
}

export async function recoverUnloaded(f: Host, next: Replay, retained: Extract<Review, { reports: unknown }>["reports"]) {
  const id = "child-prior_art_reviewer";
  expect(Object.keys(f.loaded())).not.toContain(id);
  const list = await f.request("thread/loaded/list", {});
  expect(list).toMatchObject({ ok: true, value: { data: Object.keys(f.loaded()) } });
  const events = f.turns.get(f.reviewer.env.CODEX_THREAD_ID)![0]!.items;
  const index = events.findIndex(item => item.kind === "completed" && item.agentThreadId === id);
  expect(index).toBeGreaterThanOrEqual(0);
  const [completion] = events.splice(index, 1);
  const missing = await next();
  expect(missing).toMatchObject({ kind: "blocked", reason: expect.stringContaining("prior-art-reviewer (missing)") });
  expect(missing).not.toHaveProperty("tasks");
  if (!("reports" in missing)) throw Error("Missing retained evidence");
  expect(missing.reports).toEqual(retained);
  events.splice(index, 0, completion!);
  const start = f.historicalReads.length;
  const ready = await next();
  const reads = f.historicalReads.slice(start);
  expect(reads[0]).toEqual({ id, includeTurns: false });
  expect(reads).toContainEqual({ id, includeTurns: true });
  if (!("reports" in ready)) throw Error("Missing recovered evidence");
  expect(ready.reports.slice(0, -1)).toEqual(retained);
  return ready;
}

export async function checkOverrideDrift(pilot: WorkingCopy, pickup: Pickup, next: Replay, unchanged: () => void) {
  const { cwd, root } = pickup;
  const path = requiredOverride(cwd, root);
  const saved = readFileSync(path, "utf8");
  for (const replacement of [undefined, 'developer_instructions = "Different rules."']) {
    try {
      if (replacement) pilot.write(overridePath, replacement);
      else unlinkSync(path);
      expect(() => requiredOverride(cwd, root)).toThrow();
      const replay = await next();
      expect(replay.kind).toBe("blocked");
      expect(replay).not.toHaveProperty("tasks");
    } finally { pilot.write(overridePath, saved); }
    unchanged();
  }
}
