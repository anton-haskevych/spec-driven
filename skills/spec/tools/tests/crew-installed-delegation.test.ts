import { expect, test } from "bun:test";
import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { installedDelegation } from "./support/runtime/codex/installed-delegation";
import { delegationSupport } from "./support/runtime/codex/worker-qualification";
import { createTree } from "./tree";
import { activityReview, reviewReceipt } from "./crew-review-fixture";

test("installed launch uses the completed native delegate and refuses replaced or unrelated receipts", () => {
  const tree = createTree();
  try {
    const directory = realpathSync(tree.root);
    const file = join(directory, "crew-delegation.json");
    const daemon = { cliVersion: "0.177.3", appServerVersion: "0.177.3", socketPath: "/local/daemon.sock" };
    const candidate = { root: directory, version: "2.89.0", revision: "sha256:" + "1".repeat(64) };
    const scope = { generation: crypto.randomUUID(), common: join(directory, ".git"), spec: "alpha", candidate, daemon };
    const review = reviewReceipt(directory);
    const actor = { cwd: directory, source: LOCAL_CODEX, machine: "local", user: "owner", revision: candidate.revision };
    const load = () => installedDelegation(directory, scope, actor);
    expect(load()).toBeUndefined();
    const save = () => writeFileSync(file, JSON.stringify({ schema: 1, ...scope, ...review }), { mode: 0o600 });
    save();
    review.child.thread.forkedFromId = null;
    save();
    expect(load()).toBeDefined();
    review.child.thread.forkedFromId = "other";
    save();
    expect(load()).toBeUndefined();
    review.child.thread.forkedFromId = "reviewer";
    save();
    const evidence = load();
    if (!evidence) throw Error("missing completed review");
    const result = delegationSupport(evidence, daemon).check(actor);
    if (!result.ok) throw Error(result.reason);
    expect(result.value.accepts(review.start)).toBeTrue();
    expect(installedDelegation(directory, { ...scope, spec: "other" }, actor)).toBeUndefined();
    review.child.thread.parentThreadId = "other";
    save();
    expect(result.value.current()).toBeFalse();
    expect(load()).toBeUndefined();
    review.child.thread.parentThreadId = "reviewer";
    review.child.thread.turns[0]!.status = "inProgress";
    save();
    expect(load()).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("a native review binds activity, acknowledgement and the exact helper turn without a spawn item", () => {
  const tree = createTree();
  try {
    const directory = realpathSync(tree.root);
    const scope = { generation: crypto.randomUUID(), common: join(directory, ".git"), spec: "alpha",
      candidate: { root: directory, version: "2.89.0", revision: "sha256:" + "2".repeat(64) },
      daemon: { cliVersion: "0.177.4", appServerVersion: "0.177.4", socketPath: "/local/daemon.sock" } };
    const load = (edit?: (f: ReturnType<typeof activityReview>) => void) => {
      const f = activityReview(directory);
      edit?.(f);
      writeFileSync(join(directory, "crew-delegation.json"), JSON.stringify({ schema: 1, ...scope, ...f.review }), { mode: 0o600 });
      return installedDelegation(directory, scope, { cwd: directory, machine: "local", user: "owner" });
    };
    expect(load()?.evidence()?.child.ref.id).toBe("child");
    for (const change of [
      f => f.review.input[0]!.text = "different",
      f => f.review.ack.turn.id = "different",
      f => f.childTurn.rootTurnId = "other",
      f => f.review.child.thread.sessionId = "other",
      f => f.spawn.depth = 2,
      f => f.spawn.agent_path = "/other",
      f => f.started.model = "other",
      f => f.completed.kind = "interrupted",
      f => f.completed.agentThreadId = "other",
      f => f.ownerTurn.items.splice(1, 0, f.started),
      f => f.ownerTurn.items.splice(1, 2, f.completed, f.started),
      f => f.ownerTurn.items.splice(1, 2),
      f => f.childTurn.items[0]!.type = "commandExecution",
      f => f.review.child.thread.turns.push(f.childTurn),
    ] satisfies Array<(f: ReturnType<typeof activityReview>) => unknown>) expect(load(change)).toBeUndefined();
  } finally { tree.cleanup(); }
});
