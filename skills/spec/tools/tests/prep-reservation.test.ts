import { expect, test } from "bun:test";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { LOCAL_CODEX as source } from "../hooks/codex-scope";
import { advancePrep, reservePrep, reservedPrep, type PrepPin } from "../runtime/codex/prep-reservation";
import { gitStub } from "./stub-runner";
import { createTree } from "./tree";

const sender = { source, id: "sender" };
const receiver = { source, id: "receiver" };

function fixture() {
  const tree = createTree("prep-receipt-");
  const root = realpathSync(tree.root);
  const original = join(root, "parent");
  const cwd = join(root, "pilot");
  const spare = join(root, "spare");
  for (const path of [original, cwd, spare]) mkdirSync(path);
  const pin: PrepPin = { sender, cwd, original, spec: "cart", root, revision: "sha256:" + "1".repeat(64),
    approval: "2".repeat(64), originKey: "fixture", source: "a".repeat(40), endpoint: "/fixture.sock" };
  const runner: Runner = { run(argv, options) {
    if (!options?.cwd) throw Error("need common directory");
    return gitStub({ commonDir: options.cwd }).run(argv, options);
  } };
  return { runner, pin, spare, tree };
}

test("a child cannot move to a new author clone and its clone cannot be assigned twice", () => {
  const { runner, pin, spare, tree } = fixture();
  try {
    const held = reservePrep(pin, runner);
    expect(held).toBeDefined();
    expect(reservePrep({ ...pin, cwd: spare }, runner)).toBeUndefined();
    expect(reservePrep({ ...pin, spec: "another" }, runner)).toBeUndefined();
    expect(reservedPrep(pin, runner)).toEqual(held);
    expect(() => reservedPrep({ ...pin, approval: "3".repeat(64) }, runner)).toThrow();
    writeFileSync(join(pin.cwd, "spec-driven-pickup.json.prep"), "broken");
    expect(() => reservedPrep(pin, runner)).toThrow();
    expect(reservePrep(pin, runner)).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("the bound prep author and acknowledged turn cannot be substituted", () => {
  const { runner, pin, tree } = fixture();
  try {
    const held = reservePrep(pin, runner)!;
    const stale = structuredClone(held);
    expect(advancePrep(held, { receiver: sender }, runner)).toBeFalse();
    expect(advancePrep(held, { receiver }, runner)).toBeTrue();
    expect(advancePrep(stale, { receiver }, runner)).toBeFalse();
    expect(advancePrep(held, { receiver: { source, id: "other" } }, runner)).toBeFalse();
    expect(advancePrep(held, { acknowledged: "turn" }, runner)).toBeTrue();
    expect(advancePrep(held, { first: { turn: "other", message: "item" } }, runner)).toBeFalse();
    expect(advancePrep(held, { first: { turn: "turn", message: "item" } }, runner)).toBeTrue();
    expect(reservedPrep(pin, runner)).toEqual(held);
  } finally { tree.cleanup(); }
});
