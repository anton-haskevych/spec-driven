import { expect, test } from "bun:test";
import { bindPlanningAuthor, type AuthorDeps } from "../runtime/codex/author-bridge";
import { planningAuthor } from "./codex-planning-fixture";

function authorFixture() {
  const f = planningAuthor("/pilot", "/original");
  f.approve("research", "a".repeat(40));
  f.approve("create", "b".repeat(40));
  const invite = f.approve("invite-review", "c".repeat(40));
  const connections: string[] = [];
  const host: AuthorDeps = {
    ...f.deps,
    async connectAuthor(endpoint) {
      connections.push(endpoint);
      return f.deps.connectAuthor(endpoint);
    },
  };
  const prompts = f.decisions.map(({ userText, ...prompt }) => prompt);
  return { f, invite, connections, host, prompts, bind: () => bindPlanningAuthor(invite, prompts, host) };
}

test("author reads all decisions on the observed endpoint and closes each connection", async () => {
  const { f, connections, bind, prompts } = authorFixture();
  const bound = await bind();
  if (!bound.ok) throw Error(bound.reason);
  prompts[0]!.proposal = "changed after binding";
  const read = bound.value.deps.readUserDecisions;
  expect(await read()).toEqual({ ok: true, value: f.evidence });
  f.messages.set(f.decisions[1]!.turn, "Stop");
  expect((await read()).ok).toBe(false);
  expect(connections).toEqual(["/fixture/daemon.sock", "/fixture/daemon.sock"]);
  expect(f.calls.filter(call => call === "close")).toHaveLength(2);
  expect(new Set(f.calls)).toEqual(new Set(["thread/read", "thread/turns/list", "thread/items/list", "close"]));
});

test.each(["endpoint", "identity", "root", "revision", "idle", "unavailable"] as const)(
  "a changed %s blocks another decision read before connecting", async change => {
    const { f, connections, bind, host } = authorFixture();
    const bound = await bind();
    if (!bound.ok) throw Error(bound.reason);
    if (change === "endpoint") host.observe = async input => ({ ...await f.deps.observe(input), endpoint: "/other" });
    if (change === "identity") host.env = { CODEX_THREAD_ID: "replacement" };
    if (change === "root") host.assets.root += "/other";
    if (change === "revision") host.assets.revision += "-changed";
    if (change === "idle") f.author.thread.status = { type: "idle" };
    if (change === "unavailable") delete f.threads[f.scope.author.id];
    expect((await bound.value.deps.readUserDecisions()).ok).toBe(false);
    expect(connections).toEqual([]);
  },
);

test.each(["fork", "proposal", "step", "missing", "reply"] as const)(
  "the original author and all expected decisions are required despite matching thread ID (%s)", async change => {
    const { f, invite, prompts, bind } = authorFixture();
    if (change === "fork") f.author.thread.forkedFromId = "unrelated";
    if (change === "proposal") prompts[0]!.proposal = "Different proposal";
    if (change === "step") invite.step = "create";
    if (change === "missing") prompts.pop();
    if (change === "reply") f.messages.delete(f.decisions[0]!.turn);
    const bound = await bind();
    if (!bound.ok) throw Error(bound.reason);
    expect((await bound.value.deps.readUserDecisions()).ok).toBe(false);
    expect(f.calls.at(-1)).toBe("close");
  },
);
