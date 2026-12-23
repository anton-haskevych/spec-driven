import { expect, test } from "bun:test";
import { cardDocPath } from "../cards/paths";
import { pendingFor } from "../close/board";
import type { UnsentChange } from "../record/unsent";
import { viewOf } from "./fake-record";
import { cardDoc } from "./record-factories";

const view = viewOf({
  [cardDocPath("c1")]: cardDoc({ id: "c1", coveredBy: ["alpha#2"] }),
  [cardDocPath("c2")]: cardDoc({ id: "c2", coveredBy: ["other"] }),
});
const saved = (id: number, command: string, args: unknown, held = false): UnsentChange => ({ id, command, args, held, commonDir: "/crm/.git", marker: String(id), madeAt: 0 });

test("only changes to this spec block close, and one that waits for the board is named last", () => {
  const others = [saved(1, "field", { spec: "other", key: "status", value: "active" }), saved(2, "card", { action: "update", id: "c2", fields: { note: "unrelated" } })];
  expect(pendingFor(others, "alpha", view)).toEqual({ ok: true, value: undefined });
  const waits = saved(3, "tick", { spec: "alpha", phase: "2", task: "2.3" }, true);
  expect(pendingFor([...others, waits], "alpha", view)).toEqual({ ok: true, value: { n: 3, state: "waits" } });
  expect(pendingFor([...others, waits, saved(4, "note", { spec: "alpha" })], "alpha", view)).toEqual({ ok: true, value: { n: 4, state: "unsent" } });
});

test("a card change covers a phase by its stored link or by a saved change to that link", () => {
  const changes = [saved(1, "card", { action: "update", id: "c1", fields: { note: "alpha" } }), saved(2, "card", { action: "cover", id: "c2", add: ["beta#3"], remove: ["gamma"] })];
  expect(pendingFor(changes, "alpha", view)).toEqual({ ok: true, value: { n: 1, state: "unsent" } });
  for (const spec of ["beta", "gamma"]) expect(pendingFor(changes, spec, view)).toEqual({ ok: true, value: { n: 2, state: "unsent" } });
  expect(pendingFor(changes, "bet", view)).toEqual({ ok: true, value: undefined });
});

test("a change nobody can place can't be ruled out", () => {
  expect(pendingFor([saved(1, "future", {})], "alpha", view)).toEqual({ ok: false, reason: "can't identify the spec for board change #1" });
});
