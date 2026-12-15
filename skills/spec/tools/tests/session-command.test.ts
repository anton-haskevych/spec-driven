import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import { sessionCommand, SESSION_USAGE } from "../commands/session";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { sessionDoc } from "./record-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

test("ending a session removes its document only once", async () => {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  const lastWriteAt = "2026-11-13T10:00:00Z";
  const ref = legacyClaudeRef("s3");
  const path = sessionDocPath(ref);
  const doc = sessionDoc({ ref, who: "spec-tests", host: hostname(), mode: "review", spec: "alpha", lastWriteAt });
  seedRecord(checkout.record, { [path]: doc });
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: ref.id }, now: () => new Date(lastWriteAt) });
  const end = () => sessionCommand(tree.root, ["end"], deps);
  expect(await end()).toBe("session: s3 ended; its document is removed");
  expect(docOf(checkout.record, path)).toBeUndefined();
  const tip = checkout.record.tip;
  expect(await end()).toBe("session: s3 has no document to remove");
  expect(checkout.record.tip).toBe(tip);
});

test("usage, bad mode, no session id and an invalid spec name do not register a session", async () => {
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  const run = (id: string | undefined, ...args: string[]) =>
    sessionCommand(tree.root, args, phaseDeps({ ...checkout, env: id ? { CLAUDE_CODE_SESSION_ID: id } : {} }));
  expect(await run("s1", "register", "review")).toBe(`usage: ${SESSION_USAGE}`);
  expect(await run("s1", "register", "dream", "alpha")).toBe(`usage: ${SESSION_USAGE}`);
  expect(await run(undefined, "register", "review", "alpha")).toBe("session: nothing registered; this session has no id");
  expect(await run(undefined, "end")).toBe("session: nothing to end; this session has no id");
  expect(await run("s1", "register", "review", "../x")).toBe(`usage: ${SESSION_USAGE}`);
  expect(checkout.record.tip).toBeUndefined();
});
