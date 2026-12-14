import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { cardSourceReceipt, parseCardSource, runCardSourceRequest } from "../runtime/codex/card-source-request";

const quote = 'Keep  "both" events.\nUse original labels.';
const args = ["card", "source", "c1", "--quote", quote, "--app", "mail", "--at", "2026-12-01", "--ref", "request 7"];

test("source preview preserves supplied words, role, reference and URL spelling", () => {
  const refUrl = "https://example.invalid/%41?id=27#original";
  const source = { card: "c1", role: "mention", quote, app: "mail", occurredAt: "2026-12-01", ref: "request 7" } as const;
  expect(parseCardSource(args)).toEqual(source);
  expect(parseCardSource([...args, "--role", "evidence", "--person", "Alex", "--ref-url", refUrl])).toEqual({
    ...source, role: "evidence", person: "Alex", refUrl,
  });
});

test("malformed sources, extra flags and imported authorizations fail before discovery", async () => {
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected catalog access"); };
  for (const argv of [
    [], ["reply", "card-source", "yes"], args.slice(0, 5), [...args, "--role", "origin"],
    args.with(8, ""), args.with(10, ""), [...args.slice(0, 7), "--app", "other"], [...args.slice(0, 7), "--actor", "other"],
    [...args, "--actor", "other"], [...args, "--if-version", "a".repeat(40)], [...args, "--quote", quote],
    [...args, "--ref-url", "file:///tmp/data"], [...args, "--ref-url", "https://user:token@example.invalid"],
    [...args, "--person", "name@example.com"], args.with(4, "555-555-5555"), args.with(4, " secret"),
    args.with(4, "a\u0000b"), args.with(4, "\ud800"), args.with(8, "today"), args.with(2, "c01"),
  ]) {
    expect(parseCardSource(argv)).toBeUndefined();
    expect((await runCardSourceRequest(argv, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

test("landed and pending source receipts must name this editor on this machine", () => {
  const actor = { ref: { source: LOCAL_CODEX, id: "worker" }, host: "here" };
  const queued = { kind: "queued" as const, pending: 1, notes: [] };
  const landed = { kind: "landed" as const, sha: "a".repeat(40), notes: [] };
  for (const value of [queued, landed]) {
    for (const attemptedBy of [undefined, { ...actor, host: "away" }, { ...actor, ref: { ...actor.ref, id: "peer" } }]) {
      expect(cardSourceReceipt({ ok: true, value, attemptedBy }, actor)).toMatchObject({
        ok: false, reason: expect.stringContaining("before retrying"),
      });
    }
  }
  expect(cardSourceReceipt({ ok: true, value: queued, attemptedBy: actor }, actor))
    .toMatchObject({ ok: true, value: { ...queued, message: expect.stringContaining("unconfirmed") } });
  expect(cardSourceReceipt({ ok: true, value: landed, attemptedBy: actor }, actor)).toEqual({ ok: true, value: landed });
});
