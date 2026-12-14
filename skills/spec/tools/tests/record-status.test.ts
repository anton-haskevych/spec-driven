import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { MANAGED_SOURCE } from "../cards/intents";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { OutboxEntry } from "../record/outbox";
import { runFieldRecovery } from "../runtime/codex/field-conflict";
import { describeQueued, runRecordStatus } from "../runtime/codex/record-status";
import { runRecordSync } from "../runtime/codex/record-sync";
import { legacyClaudeRef } from "../sessions/own";
import { sourceDoc } from "./record-factories";

const actor = { ref: { source: LOCAL_CODEX, id: "same-id" }, host: hostname() };
const state = { origin: "configured", publication: "not-in-local-tip", count: 1 } as const;
const entry: OutboxEntry = {
  n: 1, actor, session: actor.ref.id, queuedAt: "2026-01-01T00:00:00Z", command: "field",
  args: { key: "focus", focus: "move", value: "must", expected: "could", spec: "alpha" },
  attempt: { nonce: crypto.randomUUID(), commit: "a".repeat(40) },
};

test("only the qualified editor can see a refusal or a scoped next step", () => {
  const refused = { ...entry, refused: "private conflict detail" };
  expect(describeQueued(entry, actor, state)).toMatchObject({ mine: true, status: "queued", next: expect.stringContaining("record sync") });
  expect(describeQueued(refused, actor, state)).toMatchObject({
    mine: true, status: "refused", reason: refused.refused, next: expect.stringContaining("keep-published alpha"),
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

test("only an attempted owner refusal offers an explicit local decision, never a caller-supplied drop", async () => {
  const owner = { ...entry, args: { key: "owner", value: "Pat", expected: "Alex", spec: "alpha" },
    refused: "alpha owner changed since it was read; read it again" };
  const hint = "record keep-published alpha owner";
  expect(describeQueued(owner, actor, state).next).toContain(hint);
  for (const patch of [{ refused: undefined }, { attempt: undefined }, { actor: undefined }, { blocked: "unknown" }]) {
    expect(describeQueued({ ...owner, ...patch }, actor, state).next).not.toContain(hint);
  }
  expect(describeQueued(owner, actor, { ...state, publication: "in-local-tip" }).next).not.toContain(hint);
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected discovery"); };
  for (const args of [["record", "drop", "1"], ["record", "pending", "1"], ["record", "keep-published", "alpha", "status"],
    ["record", "keep-published", "alpha", "owner", "1"], ["reply", "keep-published", "yes"],
    ["record", "keep-published", "../alpha", "owner"]]) {
    expect((await runFieldRecovery(args, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

test("only a qualified card source offers review, without disclosing quote or accepting caller approval", async () => {
  const source = sourceDoc({ card: "c1", quote: "Private quote", role: "mention" });
  const pending = { ...entry, command: MANAGED_SOURCE, args: {
    actor, generation: crypto.randomUUID(), source, expectedTip: "a".repeat(40), cardVersion: "b".repeat(40),
  } };
  const status = describeQueued(pending, actor, state);
  expect(status).toMatchObject({ mine: true, card: "c1", next: expect.stringContaining("record sync") });
  expect(JSON.stringify(status)).not.toContain("Private quote");
  expect(describeQueued({ ...pending, refused: "conflict" }, actor, state).next).not.toContain("record sync");
  expect(describeQueued(pending, actor, { ...state, count: 2 }).next).not.toContain("record sync");
  expect(describeQueued(pending, actor, { ...state, count: 2, publication: "in-local-tip" }).next).toContain("Do not submit");
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("no discovery"); };
  for (const argv of [["record", "sync", "1"], ["record", "drop", "1"], ["reply", "sync", "yes"], ["reply", "card-source"]])
    expect((await runRecordSync(argv, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  expect(reads).toBe(0);
});
