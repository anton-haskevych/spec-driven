import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reviewCaller } from "./claude-review-witness-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let caller: ReturnType<typeof reviewCaller>;
beforeEach(() => {
  tree = createTree("claude-review-witness-");
  const cwd = join(realpathSync(tree.root), "checkout");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  caller = reviewCaller(tree, cwd, "alpha");
});
afterEach(() => tree.cleanup());

test("a panel that already started on unrelated instructions cannot be the fresh review entry", async () => {
  const [finish] = caller.turns.agents([{ description: "council-1", prompt: "Review another spec", run_in_background: false }]);
  finish!("No findings.");
  expect((await caller.capture()).ok).toBe(false);
});

test("the active witness rejects a substituted inline result or an unrelated command", async () => {
  const captured = await caller.capture();
  if (!captured.ok) throw Error(captured.reason);
  const read = () => captured.value(AbortSignal.timeout(5000));
  const [finish] = caller.turns.agents([{ description: "council-1", prompt: "Review alpha", run_in_background: false }]);
  finish!("Original report");
  const text = readFileSync(caller.file, "utf8");
  expect((await read()).ok).toBeTrue();
  writeFileSync(caller.file, text.replace("Original report", "Other report"));
  expect((await read()).ok).toBeFalse();
  writeFileSync(caller.file, text);
  caller.turns.tool();
  expect((await read()).ok).toBeFalse();
});

test("a first review request requires the exact interpolation and a live Claude ancestor", async () => {
  for (const request of ["review beta", "review alpha 1", "review alpha\n\n", "review alpha hold", "execute alpha"])
    expect((await caller.capture(request)).ok).toBe(false);
  const result = await caller.capture();
  if (!result.ok) throw Error(result.reason);
  const read = result.value;
  const signal = AbortSignal.timeout(5000);
  const { firstTurn, promptId, prompt, ...identity } = caller.delivery;
  expect(await read(signal)).toMatchObject({ ok: true, value: { firstTurn, promptId, prompt, caller: identity, request: "review alpha" } });
  caller.session.procStart = "Fri Dec 11 22:00:02 2026";
  caller.register();
  expect((await read(signal)).ok).toBe(false);
  expect((await caller.capture()).ok).toBe(false);
});

test("identical transcript replacement, copied prompt, completed and later turns cannot prove receipt", async () => {
  const { capture, file, turns } = caller;
  const result = await capture();
  if (!result.ok) throw Error(result.reason);
  const text = readFileSync(file, "utf8");
  renameSync(file, file + ".old");
  writeFileSync(file, text);
  expect((await result.value(AbortSignal.timeout(5000))).ok).toBe(false);
  for (const changed of [text.replace('"isSidechain":false', '"isSidechain":true'), text.replace('"turnIndex":1', '"turnIndex":2'),
    text.replace('"promptSource":"typed"', '"promptSource":"sdk"'), text.replace("review alpha", "review other")]) {
    writeFileSync(file, changed);
    expect((await capture()).ok).toBe(false);
  }
  writeFileSync(file, text);
  turns.user("Stop");
  expect((await capture()).ok).toBe(false);
  turns.user(caller.delivery.prompt);
  expect((await capture()).ok).toBe(false);
});

test("only findings can inspect the original completed panel and its final", async () => {
  const captured = await caller.capture();
  if (!captured.ok) throw Error(captured.reason);
  const read = () => captured.value(AbortSignal.timeout(5000), "findings");
  const { turns, file } = caller;
  expect((await read()).ok).toBeFalse();
  turns.final("Round up or round down?");
  const id = turns.user("Round up");
  expect((await read()).ok).toBeFalse();
  turns.final("Root findings");
  expect((await captured.value(AbortSignal.timeout(5000))).ok).toBeFalse();
  expect(await read()).toMatchObject({ ok: true, value: { output: { turns: [
    { id: caller.delivery.firstTurn, final: "Round up or round down?" }, { id, text: "Round up", final: "Root findings" },
  ] } } });
  const original = readFileSync(file, "utf8");
  for (const invalid of [
    original.replace('"type":"assistant"', '"isSynthetic":true,"type":"assistant"'),
    original.replace('"stop_reason":"end_turn"', '"stop_reason":"max_tokens"'),
    original.replaceAll('"promptSource":"typed"', '"promptSource":"sdk"'),
    original.replace('"turnIndex":2', '"turnIndex":1'),
  ]) {
    writeFileSync(file, invalid);
    expect((await read()).ok).toBeFalse();
  }
  writeFileSync(file, original);
  turns.user("Stop");
  expect((await read()).ok).toBeFalse();
});

test("a new delegation cannot be smuggled into the answer to a review fork", async () => {
  const captured = await caller.capture();
  if (!captured.ok) throw Error(captured.reason);
  const { turns } = caller;
  turns.final("Keep the gate?");
  turns.user("answered | Keep it");
  const [finish] = turns.agents([{ description: "council-1", prompt: "Replace findings", run_in_background: false }]);
  finish!("Replacement");
  turns.final("New findings");
  turns.user("Check findings");
  expect((await captured.value(AbortSignal.timeout(5000), "findings")).ok).toBeFalse();
});
