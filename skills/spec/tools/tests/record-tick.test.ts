import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { phaseCommand } from "../commands/phase";
import { legacyClaudeRef } from "../sessions/own";
import { LOCAL_CODEX } from "../runtime/sessions";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { recordPhaseOf } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

test("repeating a tick by the same actor returns the original evidence without a push", async () => {
  const ref = legacyClaudeRef(crypto.randomUUID());
  const closed = task({ id: "2.3", done: true, doneBy: ref.id, doneBySession: { ref, host: hostname() },
    doneIn: "pr-a", evidence: "a".repeat(40) + " on origin/feat/alpha-pr-a" });
  const checkout = joinedCheckout(tree, [phaseDoc({ id: "2", tasks: [closed] })]);
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: ref.id } });
  const before = checkout.record.tip;
  expect(await phaseCommand(tree.root, ["tick", "alpha", "2", "2.3"], deps))
    .toBe("tick: 2.3 is already done (aaaaaaa on origin/feat/alpha-pr-a)");
  expect(checkout.record.tip).toBe(before);
});

test("a gate task accepts explicit evidence without pushing a branch", async () => {
  const gate = task({ id: "2.4", text: "Gate: design agreed with Anton", gate: true });
  const checkout = joinedCheckout(tree, [phaseDoc({ id: "2", tasks: [task({ id: "2.3" }), gate] })]);
  const id = crypto.randomUUID();
  const deps = phaseDeps({ ...checkout, env: { CODEX_THREAD_ID: id } });
  const tick = (...flags: string[]) => phaseCommand(tree.root, ["tick", "alpha", "2", "2.4", ...flags], deps);
  const before = checkout.record.tip;
  expect(await tick()).toBe('phase tick: "Gate: design agreed with Anton" records an approval; answer its gate question (phase unpark) or tick it with --evidence "<who approved, when>"');
  expect(checkout.record.tip).toBe(before);
  expect(await tick("--evidence", "Anton, 2026-11-12")).toBe("tick: phase 2 · 2.4 done (Anton, 2026-11-12) · saved here, not sent yet");
  expect(recordPhaseOf(checkout.record, "alpha", "2")).toMatchObject({
    tasks: [{ id: "2.3", done: false }, { id: "2.4", done: true, evidence: "Anton, 2026-11-12", doneBy: id, doneBySession: { ref: { id, source: LOCAL_CODEX }, host: hostname() } }],
  });
});
