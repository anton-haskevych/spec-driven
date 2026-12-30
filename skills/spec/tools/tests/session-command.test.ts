import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { sessionCommand, SESSION_USAGE } from "../commands/session";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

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
