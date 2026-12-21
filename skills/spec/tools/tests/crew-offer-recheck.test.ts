import { recheckOffers } from "../crew/slot-recheck";
import { expect, spyOn, test } from "bun:test";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as transport from "../crew/coordinator-process";
import { issueGrant, pauseIdentity, storedGrant } from "../crew/run-authority";
import { newRunFile, transferOwner, withState } from "../crew/run-state";
import { slotStore } from "../crew/slot-store";
import { enrolled } from "./machine-fixture";
import { createTree } from "./tree";

test("only the new recipient wakes after each lost turn, pause and transfer", () => {
  const tree = createTree("offers-");
  const root = realpathSync(tree.root);
  const repo = join(root, "repo");
  mkdirSync(repo);
  const index = enrolled(root, [repo]);
  const read = () => slotStore(index, () => true).rows;
  const wakes: string[] = [];
  const send = spyOn(transport, "sendRecheck").mockImplementation(async (_, hint) => {
    const offered = read().find(row => row.offer);
    if (offered?.grant === hint.grant && hint.kind === "capacity") wakes.push(offered.run);
    return "";
  });
  try {
    const store = slotStore(index, () => true);
    const clock = { boot: "test", time: 0 };
    const runs = [..."abcde"].map(spec => {
      const run = "run-" + spec + ".md";
      const binding = { repository: repo, checkout: repo, generation: "a".repeat(64), machine: "mac",
        runtime: "codex" as const, epoch: index.epoch, revision: "sha256:" + "b".repeat(64) };
      const base = newRunFile({ spec, started: "now", runner: "me", overseer: "owner", caps: { workers: 1, babysitters: 1 } });
      const text = issueGrant(transferOwner(base, "owner", "mac")!, binding, { job: "j", phase: "1", key: "first" });
      const path = tree.write("repo/spec-board/crew/" + run, text);
      store.advance(0, () => true, { repository: repo, run, generation: binding.generation, controller: pauseIdentity(text),
        grant: storedGrant(text)!.id, target: JSON.stringify(["execute", spec, "2"]), key: spec }, clock);
      return { text, path, run };
    });
    store.advance(1, () => true, undefined, clock);
    const sweep = () => recheckOffers(root, { clock });
    for (let i = 0; i < 2; i++) {
      clock.time = read()[0]!.offer!.until;
      sweep();
    }
    const paused = runs[2]!;
    writeFileSync(paused.path, withState(paused.text, "paused"));
    sweep();
    const moved = runs[3]!;
    writeFileSync(moved.path, transferOwner(moved.text, "other", "mac")!);
    sweep();
    sweep();
    expect(wakes).toEqual(runs.map(row => row.run));
    expect(send).toHaveBeenCalledTimes(5);
  } finally { send.mockRestore(); tree.cleanup(); }
});
