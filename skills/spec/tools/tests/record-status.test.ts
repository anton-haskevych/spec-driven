import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { OutboxEntry } from "../record/outbox";
import { describeQueued, runRecordStatus } from "../runtime/codex/record-status";
import { legacyClaudeRef } from "../sessions/own";

const actor = { ref: { source: LOCAL_CODEX, id: "same-id" }, host: hostname() };
const state = { origin: "configured", publication: "not-in-local-tip", count: 1 } as const;
const entry: OutboxEntry = {
  n: 1, actor, session: actor.ref.id, queuedAt: "2026-01-01T00:00:00Z", command: "field",
  args: { key: "focus", focus: "move", value: "must", expected: "could", spec: "alpha" },
  attempt: { nonce: crypto.randomUUID(), commit: "a".repeat(40) },
};

test("only the qualified editor can see a refusal or a scoped next step", () => {
  const refused = { ...entry, refused: "private conflict detail" };
  expect(describeQueued(entry, actor, state)).toMatchObject({ mine: true, status: "queued", next: expect.stringContaining("original writer") });
  expect(describeQueued(refused, actor, state)).toMatchObject({
    mine: true, status: "refused", reason: refused.refused, next: expect.stringContaining("Keep the refused change"),
  });
  const other = { ...actor, ref: legacyClaudeRef(actor.ref.id) };
  for (const owner of [other, undefined]) {
    const row = describeQueued({ ...refused, actor: owner }, actor, state);
    expect(row).toMatchObject({ mine: false, status: "other", owner: expect.stringContaining("claude/claude-code") });
    expect(JSON.stringify(row)).not.toMatch(/private|focus|must|alpha|refused|keep-published/);
  }
});

test("unsafe, interrupted and mixed queues never suggest a blind retry", async () => {
  for (const params of [{ count: 2 }, { origin: "missing" }, { origin: "unverified" }, { publication: "unverified" }] as const)
    expect(describeQueued(entry, actor, { ...state, ...params }).next).not.toContain("record sync");
  expect(describeQueued(entry, actor, { ...state, publication: "in-local-tip" }).next).toContain("Do not resend");
  expect(describeQueued({ ...entry, blocked: "unsupported" }, actor, state)).toMatchObject({ owner: null, status: "blocked" });
  expect(describeQueued({ ...entry, command: "unknown" }, actor, state)).toMatchObject({ status: "blocked" });
  for (const argv of [["record", "sync"], ["record", "status", "--fetch"], ["record", "status", actor.ref.id]])
    expect((await runRecordStatus(argv)).ok).toBeFalse();
});
