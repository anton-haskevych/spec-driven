import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { verifyAttempt } from "../runtime/codex/plan-attempt";
import { checkPriorReceipts, checkReceipts } from "../runtime/codex/planning-decisions-native";
import { publicationAuthor } from "../runtime/codex/planning-publication-git";
import { planningAuthor } from "./codex-planning-fixture";
import { fakeRecord, seedRecord } from "./fake-record";
import { sequencedRunner, stubRunner } from "./stub-runner";

test("the approved board child includes every original blob and only its own cleanup", () => {
  const port = fakeRecord();
  const base = { kind: "at", sha: seedRecord(port, { other: { owner: "peer" } }) } as const;
  const changes = [{ path: "plan", text: "v1" }, { path: "actor", text: "native" }];
  const sha = port.landFromAnotherMachine(changes);
  const ended = port.landFromAnotherMachine([{ path: "actor", text: undefined }]);
  const attempt = { base, sha, ended, receipt: "approved" };
  const expected = { actor: "actor", who: "owner", changes };
  const check = (parent = sha, who = "owner") => {
    const runner = sequencedRunner([[["git"], [base.sha, parent].map(p => ({ stdout: [p, who, who].join("\0") }))]]);
    return verifyAttempt(gitAt("/repo", runner), port, attempt, expected);
  };
  expect(check()).toBeTrue();
  expect(check(base.sha)).toBeFalse();
  expect(check(sha, "peer")).toBeFalse();
  changes[1]!.text = "peer";
  expect(check()).toBeFalse();
  changes[1]!.text = "native";
  changes.push({ path: "other", text: "overwritten" });
  expect(check()).toBeFalse();
});

test("all three file commits require the configured author and committer", () => {
  const actor = "Owner <owner@example.com>";
  const runner = stubRunner([
    [["git", "var"], { stdout: actor + " 123 +0000" }],
    [["git", "--no-replace-objects"], { stdout: [actor, actor].join("\0") }],
  ]);
  const head = "a".repeat(40), publish = "b".repeat(40);
  expect(publicationAuthor(gitAt("/repo", runner), head, publish)).toBe(actor);
  expect(runner.calls.slice(1).map(call => call.at(-2))).toEqual([head, publish, publish + "^2"]);
  const wrong = sequencedRunner([[["git"], [{ stdout: actor + " 123 +0000" }, { stdout: [actor, "Peer"].join("\0") }]]]);
  expect(publicationAuthor(gitAt("/repo", wrong), head, publish)).toBeUndefined();
});

test("a prior interrupted approval proves history only and cannot authorize a fresh send", async () => {
  const f = planningAuthor("/pilot", "/original");
  f.approve("research", "a".repeat(40));
  const turn = f.turns[0]!;
  const question = f.questions.get("initial")!, reply = f.messages.get(turn.id)!;
  const receipts = [{ questionTurn: "initial", turn: turn.id, question, reply }];
  turn.status = "interrupted";
  f.turns.unshift({ id: "now", status: "inProgress" });
  await checkPriorReceipts(f, f.scope, receipts);
  await expect(checkReceipts(f, f.scope, receipts)).rejects.toThrow();
  f.questions.set("initial", "Changed");
  await expect(checkPriorReceipts(f, f.scope, receipts)).rejects.toThrow();
  f.questions.set("initial", question);
  f.turns.splice(2, 0, { id: "unexpected", status: "completed" });
  await expect(checkPriorReceipts(f, f.scope, receipts)).rejects.toThrow();
});
