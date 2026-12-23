import { prStatus } from "../commands/pr/status";
import { prView } from "./pr-factories";
import { stubRunner } from "./stub-runner";
import { expect, test } from "bun:test";
import { knownWorker } from "../crew/known-worker";
import { livenessOf } from "../runtime/liveness";
import { nativeCrew } from "../runtime/codex/native-crew";
import { withSessionHost } from "../runtime/crew-host";
import { crewTree } from "./crew-tick-fast";
import { assignedWorker, codexOn } from "./crew-native-fixture";

test.each([
  ["thread/turns/list", "history"], ["thread/items/list", "history"], ["thread/resume", "attachment"],
  ["turn/start", "start"], ["turn/steer", "steer"],
] as const)("failure of %s is attributed without exposing the payload", async (method, stage) => {
  const f = await assignedWorker();
  if (method === "turn/steer") {
    f.history.unloaded = false;
    f.complete("inProgress");
  }
  const rpc: typeof f.rpc = { close() {}, async request(name, params) {
    if (name === method) return { ok: false, reason: "private payload" };
    if (name === "thread/resume") { f.history.unloaded = false; return { ok: true, value: {} }; }
    return f.rpc.request(name, params);
  } };
  const outcome = await codexOn(rpc).send(knownWorker(f.original), { text: "private instruction", resume: method !== "turn/steer" }, async (_, issue) => void issue());
  const error = "reason" in outcome ? outcome.reason : "";
  expect(error).toContain(stage + " · " + method);
  expect(error).toMatch(/\d+ ms/);
  expect(error).not.toContain("private");
});

test("a held worker cannot prevent a verified peer and independent PR status from progressing", async () => {
  const tree = crewTree();
  const pending = Promise.withResolvers<void>();
  const seen: string[] = [];
  const f = await assignedWorker();
  const slow = structuredClone(f.original);
  slow.session.id = "slow";
  slow.reservation.cwd = "/other";
  slow.reservation.launchKey = "other";
  const rpc: typeof f.rpc = { close() {}, async request(method, params) {
    if (method === "thread/read" && params.threadId === "slow") {
      seen.push("blocked");
      await pending.promise;
      return { ok: false, reason: "Codex RPC timed out" };
    }
    if (method === "thread/read" && params.threadId === "worker") seen.push("peer");
    return f.rpc.request(method, params);
  } };
  const readings = codexOn(rpc).list([knownWorker(slow), knownWorker(f.original)]);
  try {
    const caller = nativeCrew({ own: f.host.own, cwd: "/work/repo", revision: f.host.revision, rpc });
    await caller.refresh("caller");
    const runner = stubRunner([[["gh", "pr", "view", "871"], { stdout: JSON.stringify(prView({ number: 871, state: "MERGED" })) }],
      [["git", "symbolic-ref"], { stdout: "origin/main\n" }]]);
    const result = await withSessionHost(caller, () => prStatus(tree.root, ["871"], runner));
    expect(result).toContain("verdict: merged");
    expect(new Set(seen)).toEqual(new Set(["blocked", "peer"]));
  } finally { pending.resolve(); await readings; tree.cleanup(); }
  expect((await readings).map(({ id, facts }) => [id, livenessOf(facts).kind])).toEqual([["codex-slow", "unknown"], ["codex-worker", "ended"]]);
});
