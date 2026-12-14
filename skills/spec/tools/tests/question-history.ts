import assert from "node:assert/strict";
import { join } from "node:path";
import type { BoardReaders } from "../runtime/codex/board-host";
import type { PlanningReads } from "../runtime/codex/planning-decisions-native";
import type { boardCommands } from "./board-command-fixture";
import { nativeThread } from "./codex-fixture";

type Fixture = ReturnType<typeof boardCommands>;
const skill = { type: "skill", name: "spec-driven:spec", path: join(import.meta.dir, "../../..", "spec/SKILL.md") };

function recordedTurns(turn: Fixture["turn"], request: string) {
  return [
    { id: turn.id, status: turn.question ? "completed" : "inProgress", items: [
      { type: "userMessage", id: "request", content: [skill, { type: "text", text: request || turn.request }] },
      ...(turn.question ? [{ type: "agentMessage", id: "question", phase: "final_answer", text: turn.question }] : []),
    ] },
    ...(turn.question && turn.answer ? [{ id: turn.id + "-reply", status: "inProgress", items: [
      { type: "userMessage", id: "answer", content: [{ type: "text", text: turn.answer }] },
    ] }] : []),
  ];
}

export function questionHistory({ readers, cwd, own, turn }: Fixture) {
  const fault = { attention: "", root: "", page: "", missingRestart: false, wrongMessage: false, unavailable: false };
  const trace = { opens: 0, closes: 0, roots: 0, pages: 0 };
  const history: PlanningReads = { async request(method, params) {
    assert.equal(params.threadId, own.id);
    if (method === "thread/read") {
      trace.roots++;
      const thread = { ...nativeThread(own.id, cwd).thread, status: { type: "active", activeFlags: fault.attention ? [fault.attention] : [] }, turns: recordedTurns(turn, fault.root) };
      return { ok: true, value: { thread } };
    }
    const rows = recordedTurns(turn, fault.page);
    if (method === "thread/turns/list")
      return { ok: true, value: { data: rows.toReversed().map(({ id, status }) => ({ id, status })), nextCursor: null } };
    const turnId = params.turnId;
    if (turnId === turn.id) trace.pages++;
    const data = rows.find(row => row.id === turnId)!.items.map(item => ({ turnId, item }));
    return { ok: true, value: { data, nextCursor: null } };
  } };
  const board: BoardReaders["board"] = {
    ...readers.board,
    async history(socket) {
      assert.deepEqual(socket, ["fixture"]);
      if (fault.unavailable) return;
      trace.opens++;
      return { ...history, close() { trace.closes++; } };
    },
    async capture(input, stage) {
      const capture = await readers.board.capture(input, stage);
      if (!capture.ok) return capture;
      const { refresh, selectionId, originalTurn } = capture.value;
      const restartReply = { turnId: selectionId, messageId: "answer", questionId: "question" };
      return { ok: true, value: { ...capture.value, async refresh(signal) {
        const result = await refresh(signal);
        if (!result.ok || fault.missingRestart) return result;
        const { ref, assetsAtLoad } = result.value.receipts[0]!;
        const observed = { threadId: own.id, cwd, turnId: originalTurn, messageId: fault.wrongMessage ? "other" : "request",
          skill, ...(stage === "reply" && { restartReply }) };
        return { ok: true, value: { ...result.value, receipts: [{ ref, cwd, assetsAtLoad, kind: "codex-skill", observed }] } };
      } } };
    },
  };
  return { readers: { ...readers, board }, fault, trace };
}
