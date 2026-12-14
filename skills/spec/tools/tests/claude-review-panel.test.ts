import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { ClaudeAgentCall } from "../runtime/claude/review-calls";
import { claudeReviewPanel } from "../runtime/claude/review-panel";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("claude-panel-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const cwd = realpathSync(tree.root);
  const calls: ClaudeAgentCall[] = [];
  const reviewer = legacyClaudeRef(crypto.randomUUID());
  const panel = claudeReviewPanel({
    kind: "received", attempt: "attempt", firstTurn: "first", promptId: "request", reviewer,
    invitation: {
      kind: "invitation-only", author: { source: LOCAL_CODEX, id: "author" }, publicationTurn: "published",
      receiptDigest: "a".repeat(64), reviewTurn: "review",
      target: { cwd, spec: "checkout", branch: "main", commit: "b".repeat(40) },
      reviewer: { kind: "fresh-root", source: CLAUDE_CODE_SOURCE, installation: {
        root, revision: "sha256:" + "c".repeat(64), version: "2.87.0", enabled: true, id: "spec-driven@spec-driven-marketplace",
      } },
      entry: { prompt: "/spec-driven:spec review checkout", skill: join(root, "skills/spec/SKILL.md"), procedure: join(root, "skills/spec/review.md") },
    },
  }, async () => structuredClone(calls));
  function batch(tasks: typeof panel.tasks, text: string) {
    const message = crypto.randomUUID();
    const rows = tasks.map(input => ({ id: crypto.randomUUID(), message, input, report: { agent: crypto.randomUUID(), text } }));
    calls.push(...rows);
    return rows;
  }
  const council = batch(panel.tasks, "Keep the owner gate.");
  return { panel, calls, council, reviewer, batch };
}

test.each(["missing", "duplicate", "wrong prompt", "background", "same reviewer"] as const)(
  "council cannot open specialist review with %s", async fault => {
    const { panel, calls, reviewer } = fixture();
    const first = calls[0]!;
    if (fault === "missing") calls.pop();
    if (fault === "duplicate") first.input = calls[1]!.input;
    if (fault === "wrong prompt") first.input = { ...panel.tasks[0], prompt: "Review a different plan." };
    if (fault === "background") first.input = { ...panel.tasks[0], run_in_background: true };
    if (fault === "same reviewer") first.report!.agent = reviewer.id;
    expect((await panel.readCouncil()).ok).toBeFalse();
  });

test.each(["missing", "wrong seat", "shared agent", "changed council", "split batch", "no verdict", "complete"] as const)(
  "read-only specialist evidence with %s", async fault => {
    tree.write(".claude/agents/integration-architect.md", "Check joins.");
    tree.write(".codex/agents/integration-architect.toml", 'developer_instructions = "Other host"');
    const { panel, calls, council, batch } = fixture();
    const result = await panel.readCouncil();
    if (!result.ok) throw Error(result.reason);
    const group = result.specialists({ phaseTable: "1 Discounts", graph: "checkout", ledgerPaths: [], playbooks: "", lessons: "" });
    expect(group.tasks[1]?.prompt).toContain(".claude/agents/integration-architect.md");
    const rows = batch(group.tasks, "## Overall assessment\n- verdict: sound");
    if (fault === "missing") calls.pop();
    if (fault === "wrong seat") rows[0]!.input = rows[1]!.input;
    if (fault === "shared agent") rows[0]!.report.agent = council[0]!.report.agent;
    if (fault === "changed council") council[0]!.report.text = "Replacement";
    if (fault === "split batch") rows[0]!.message = crypto.randomUUID();
    if (fault === "no verdict") rows[0]!.report.text = "Still working.";
    expect((await group.readPanel()).ok).toBe(fault === "complete");
  });

test("a late report can fill a missing seat without replacing earlier specialist evidence", async () => {
  const { panel, calls, batch } = fixture();
  const council = await panel.readCouncil();
  if (!council.ok) throw Error(council.reason);
  const group = council.specialists({ phaseTable: "1 Discounts", graph: "checkout", ledgerPaths: [], playbooks: "", lessons: "" });
  const rows = batch(group.tasks, "## Overall assessment\n- verdict: sound");
  const last = calls.at(-1)!;
  const report = last.report!;
  delete last.report;
  expect((await group.readPanel()).ok).toBeFalse();
  last.report = report;
  const first = rows[0]!;
  const agent = first.report.agent;
  first.report.agent = crypto.randomUUID();
  expect((await group.readPanel()).ok).toBeFalse();
  first.report.agent = agent;
  const complete = await group.readPanel();
  if (!complete.ok) throw Error(complete.reason);
  complete.value.specialists[0]!.text = "edited preview";
  expect((await group.readPanel()).ok).toBeTrue();
  first.message = crypto.randomUUID();
  for (const row of rows) row.message = first.message;
  expect((await group.readPanel()).ok).toBeFalse();
});
