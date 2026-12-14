import { expect } from "bun:test";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { openManagedAssignments } from "../runtime/codex/managed-review-assignments";
import { ManagedReviewBinding } from "../runtime/codex/managed-review-binding";
import type { composeManagedReview } from "../runtime/codex/managed-review-compose";
import type { ConfirmedReviewer } from "../runtime/codex/managed-review-result";
import { pickupFile } from "../runtime/codex/pickup-state";
import { assignmentCommand } from "../runtime/codex/review-assignment";
import type { ReviewContext } from "../runtime/codex/review-panel-prompts";
import type { SessionSnapshot } from "../runtime/sessions";
import type { panelForPickup } from "./codex-reviewer-receipts-fixture";
import type { ReviewController } from "./managed-review-pending";
import type { ReviewTrial } from "./managed-review-controller";
import { runtimeSession } from "./runtime-claim-factories";

export interface AssignmentFixture extends Pick<ReturnType<typeof panelForPickup>, "rows"> {
  inputs: Parameters<typeof composeManagedReview>[1];
  assignments: Map<string, string>;
  recipient: { snapshot: SessionSnapshot };
  context: ReviewContext;
  confirmation: ConfirmedReviewer;
  useReads?: (source: AssignmentFixture["inputs"]["reads"]) => void;
  review?: Awaited<ReturnType<ReviewTrial["select"]>>["review"];
}

export function liveAssignments({ inputs, rows, recipient, assignments, context }: AssignmentFixture) {
  const snapshot = recipient.snapshot;
  const [author, reviewer] = snapshot.sessions;
  if (!author || !reviewer) throw Error("Missing fixture roots");
  const { cwd, ref } = reviewer;
  const roots = [author, { ...reviewer, status: "busy" as const }];
  const owner = ref.id;
  const parent = rows.get(owner)!;
  const active = { type: "active", activeFlags: [] };
  const childIds = new Set<string>();
  const done = new Set<string>();
  const authority: AssignmentFixture["inputs"] = {
    ...inputs, reads: { source: LOCAL_CODEX, async request(method, params) {
      const id = String(params.threadId);
      if (done.has(id)) return inputs.reads.request(method, params);
      if (id !== owner && !childIds.has(id)) throw Error("Unexpected thread");
      const items = id === owner ? parent.filter(({ item }) => item.type === "userMessage"
        || done.has(String(item.agentThreadId)) || (item.kind === "started" && childIds.has(String(item.agentThreadId))))
        : rows.get(id)!.slice(0, 1).map(({ turnId, item }) => ({ turnId, item: {
          id: item.id, type: item.type, command: item.command, cwd: item.cwd, status: "inProgress",
        } }));
      const turn = { id: items[0]!.turnId, status: "inProgress", items: items.map(row => row.item) };
      if (method === "thread/turns/list") return { ok: true, value: { data: [turn], nextCursor: null } };
      if (method === "thread/items/list") {
        const page = items.slice(0, Number(params.limit));
        return { ok: true, value: { data: page, nextCursor: page.length < items.length ? "more" : null } };
      }
      const read = await inputs.reads.request(method, { ...params, includeTurns: false });
      if (!read.ok || !isRecord(read.value) || !isRecord(read.value.thread)) throw Error("Missing fixture thread");
      return { ok: true, value: { thread: { ...read.value.thread, status: active, turns: [turn] } } };
    } },
  };
  function prepare(specialists: boolean) {
    childIds.clear();
    for (const [role, child] of assignments) if (role.startsWith("council-") !== specialists) childIds.add(child);
    recipient.snapshot = { ...snapshot, sessions: [...roots,
      ...[...childIds].map(id => runtimeSession({ source: LOCAL_CODEX, id }, { cwd, status: "busy", parent: ref }))] };
  }
  function stage(specialists: boolean) {
    prepare(specialists);
    const selection = specialists ? { context } : {};
    return openManagedAssignments("checkout", authority, selection);
  }
  return { authority, stage, prepare, done, restore() { recipient.snapshot = snapshot; } };
}

export async function execute(command: string, child: string, cwd: string) {
  const proc = Bun.spawn(command.split(" "), { cwd, stdout: "pipe", stderr: "pipe", timeout: 12_000,
    env: { PATH: process.env.PATH, CODEX_THREAD_ID: child, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  const [code, output, error] = await Promise.all([proc.exited, proc.stdout.text(), proc.stderr.text()]);
  return { code, output, error };
}

export async function runAssignmentCommands(f: AssignmentFixture, draft: { path: string; text: string }, finish: () => void) {
  if (!f.review) throw Error("Missing controller");
  const live = liveAssignments(f);
  f.useReads?.(live.authority.reads);
  live.prepare(false);
  const binding = await ManagedReviewBinding.read("checkout", f.inputs);
  if (!binding) throw Error("missing assignment binding");
  const { cwd, common } = binding.confirmation.invitation.scope.publication;
  const file = pickupFile(cwd, f.inputs.runner);
  const board = join(common, "spec-board");
  const boardState = () => readdirSync(board, { recursive: true, encoding: "utf8" }).sort().map(name => {
    const { mtimeMs, size } = statSync(join(board, name));
    return [name, mtimeMs, size];
  });
  const before = boardState();
  expect(existsSync(file)).toBeFalse();
  const local = assignmentCommand(binding.scope.pickup, "council_1", {});
  expect(await execute(local, "council-1", cwd)).toEqual({ code: 1, output: "", error: "" });
  const controller: ReviewController = {
    async capacity() { return 3; },
    async assign(stage, tasks) {
      expect(tasks.length).toBeLessThanOrEqual(3);
      for (const { task_name, command, fork_turns } of tasks) {
        expect(fork_turns).toBe("none");
        expect(task_name.startsWith("council_")).toBe(stage === "council");
        const child = f.assignments.get(task_name.replaceAll("_", "-"))!;
        const first = f.rows.get(child)![0]!.item;
        expect(first.command).toBe(command);
        if (task_name === "council_1") {
          const original = f.confirmation.firstTurn;
          f.confirmation.firstTurn = "different";
          expect(await execute(command, child, cwd)).toEqual({ code: 1, output: "", error: "" });
          f.confirmation.firstTurn = original;
        }
        const actual = await execute(command, child, cwd);
        expect(actual.code).toBe(0);
        expect(actual.error).toBe("");
        expect(actual.output).toBe(String(first.aggregatedOutput));
        first.aggregatedOutput = actual.output;
        first.exitCode = actual.code;
        live.done.add(child);
      }
    },
    async verifyCouncil(reports) {
      expect(reports.map(row => row.text)).toEqual([1, 2, 3, 4].map(i => "Private advice. council-" + i));
      live.prepare(true);
      return { ok: true, value: f.context };
    },
    async waitForIdle() {
      // Delivery must leave the board alone. The subsequent published-plan
      // check in composition refreshes the cache access timestamp.
      expect(boardState()).toEqual(before);
      live.restore();
      finish();
    },
    async synthesize(snapshot) {
      expect(snapshot.reports).toHaveLength(9);
      expect(snapshot.batches.map(batch => batch.requested.length)).toEqual([3, 1, 3, 2]);
      return { ok: true, value: draft };
    },
  };
  const result = await f.review(controller);
  expect(result.kind).toBe("pending-findings");
  expect(result.receipt.draft).toEqual(draft);
  await expect(f.review(controller)).rejects.toThrow();
  expect(existsSync(file)).toBeFalse();
  return result;
}
