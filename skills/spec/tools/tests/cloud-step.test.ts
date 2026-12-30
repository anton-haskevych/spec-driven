import { expect, test } from "bun:test";
import type { CloudReport } from "../crew/rules/cloud-report";
import { cloudNews, silenceOf } from "../crew/rules/cloud-times";
import { nextCloudStep, whoHears, type CloudSeen } from "../crew/rules/cloud-step";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";

const NOW = 1000;
const row = (cloud: Partial<CloudRun>, state: Worker["state"] = "started", message?: Worker["message"]): Worker =>
  ({ id: "1a2b3c4d", project: "crm", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 0, state, ...(message && { message }), cloud: { branch: "cloud/alpha-2-1a2b3c4d", base: "b", ...cloud } });
const seen = ({ tasks = [], unsaid = [], ...more }: Partial<Omit<CloudSeen, "report">> & Partial<CloudReport> = {}): CloudSeen =>
  ({ tip: "t", open: new Set(["2.1"]), unsaid, report: { tasks, state: { kind: "working" }, acknowledged: 0, problems: [], ...more }, ...more });

const done = { state: { kind: "done", checks: "passed", sha: "t" } } as const, named = { tasks: [{ id: "2.1", sha: "a" }] }, due = { leaves: { by: NOW, why: "stopped" as const } };
const parked = { state: { kind: "parked", question: "Which?", sha: "t" } } as const, MESSAGE = { resume: false, turns: "", boundary: "", input: "", number: 1 };
const rows: [string, Worker, CloudSeen, string | undefined][] = [
  ["nothing was pushed", row({}), seen({ tip: "b" }), undefined],
  ["nothing was pushed, and it is to end", row(due), seen({ tip: "b" }), "hand over"],
  ["a new commit goes home before it is delivered", row({ carried: "s" }), seen({ ...done, open: new Set() }), "land"],
  ["the board lost a tick", row({ carried: "t" }), seen(named), "land"],
  ["a commit that came back is not tried again", row({ carried: "s", returned: [{ about: "moved", tip: "t" }] }), seen({ ...named, ...done }), undefined],
  ["it came back, and the worker is to end", row({ ...due, returned: [{ about: "moved", tip: "t" }] }), seen(named), "hand over"],
  ["done", row({ carried: "t" }), seen({ ...done, open: new Set(), unsaid: ["a note nobody reads"] }), "deliver"],
  ["a note came back, and that holds nothing up", row({ carried: "t", returned: [{ about: "notes", tip: "t" }] }), seen({ ...done, open: new Set() }), "deliver"],
  ["done, while it is to end", row({ ...due, carried: "t" }), seen({ ...done, open: new Set() }), "deliver"],
  ["it stopped answering, and its last push is home", row({ carried: "t" }), seen({ silence: "close" }), "hand over"],
  ["it never pushed anything", row({}), seen({ tip: "b", silence: "close" }), "hand over"],
  ["quiet before its first push", row({}), seen({ tip: "b", silence: "nudge" }), "nudge"],
  ["quiet, and something came back before", row({ carried: "t" }), seen({ unsaid: ["a note"], silence: "nudge" }), "turn back"],
  ["quiet, while it is to leave", row({ leaves: { by: NOW + 1, why: "stopped" }, carried: "t" }), seen({ silence: "nudge", unsaid: ["a note"] }), undefined],
  ["it asks", row({ carried: "t" }), seen(parked), "ask"],
  ["its question is with a person", row({ carried: "t", question: { sha: "t", on: { board: "at" } } }), seen(parked), undefined],
  ["its question was not kept", row({ carried: "t", question: { sha: "t", on: { board: "at" } } }), seen({ ...parked, isUnasked: true }), "ask"],
  ["somebody answered", row({ carried: "t", question: { sha: "t", on: { board: "at" } } }), seen({ ...parked, answer: "yes" }), "answer"],
  ["the answer is on its way", row({ carried: "t", question: { sha: "t", on: { board: "at" }, answerNumber: 1 } }, "started", MESSAGE), seen({ ...parked, answer: "yes" }), undefined],
  ["the answer got lost", row({ carried: "t", lastNumber: 1, question: { sha: "t", on: { board: "at" }, answerNumber: 1 } }), seen({ ...parked, answer: "yes" }), "answer"],
  ["the answer got lost twice", row({ carried: "t", lastNumber: 1, secondChanceAt: 5, question: { sha: "t", on: { board: "at" }, answerNumber: 1 } }), seen({ ...parked, answer: "yes", hadSecondChance: true }), undefined],
  ["the answer is confirmed, and it asks something else", row({ carried: "t", lastNumber: 1, question: { sha: "s", on: { board: "at" }, answerNumber: 1 } }), seen({ ...parked, answer: "yes", acknowledged: 1 }), "ask"],
  ["an answer waits, and it asks something else", row({ carried: "t", question: { sha: "s", on: { board: "at" } } }), seen({ ...parked, answer: "yes" }), "answer"],
  ["the next question waits until the answer arrived", row({ carried: "t", question: { sha: "s", on: { board: "at" }, answerNumber: 1 } }, "started", MESSAGE), seen({ ...parked, answer: "yes" }), undefined],
  ["the last push counts until then", row({ leaves: { by: NOW + 1, why: "stopped" }, carried: "t" }), seen(), undefined],
  ["done too early", row({ carried: "t" }), seen({ unsaid: ["done, but"], doneTooEarly: true }), "turn back"],
  ["it left, whatever it pushed since", row({}, "ended"), seen(done), undefined],
];
test.each(rows)("%s", (_, worker, given, step) => expect(nextCloudStep(worker, given, NOW)?.kind).toBe(step as never));

const MINUTE = 60_000, report = seen().report;
const silent = (cloud: Partial<CloudRun>, { sentAt = 0, since = 0, readAt }: { sentAt?: number; since?: number; readAt: number }, more: Partial<CloudReport> = {}) =>
  silenceOf({ ...row(cloud), sentAt: sentAt * MINUTE }, { tip: "t", since: since * MINUTE, readAt: readAt * MINUTE }, { ...report, ...more });

test("45 quiet minutes give one second chance and 30 more close the launch, by the last look at origin", () => {
  expect([silent({}, { since: 10, readAt: 54 }), silent({}, { since: 10, readAt: 55 })]).toEqual([undefined, "nudge"]);
  const nudged = { secondChanceAt: 55 * MINUTE };
  expect([silent(nudged, { since: 10, sentAt: 55, readAt: 84 }), silent(nudged, { since: 10, sentAt: 55, readAt: 85 })]).toEqual([undefined, "close"]);
  // It pushed after that, so its silence begins again.
  expect([silent(nudged, { since: 60, sentAt: 55, readAt: 104 }), silent(nudged, { since: 60, sentAt: 55, readAt: 105 })]).toEqual([undefined, "nudge"]);
});

test("one that never pushed gets 15 minutes and 15 more, and the wait ends at the same minute", () => {
  const at = (cloud: Partial<CloudRun>, readAt: number) => {
    // Its branch was seen for the first time long after it was made, and that is no push.
    const worker = { ...row(cloud), sentAt: 0 }, branch = { tip: "b", since: 14 * MINUTE, readAt: readAt * MINUTE };
    return [silenceOf(worker, branch), cloudNews(worker, branch, { at: 1, now: readAt * MINUTE })];
  };
  expect([at({}, 14)[0], at({}, 15)[0]]).toEqual([undefined, "nudge"]);
  const told = { secondChanceAt: 15 * MINUTE };
  expect([at(told, 29), at(told, 30)]).toEqual([[undefined, undefined], ["close", "alpha execute 2 stayed quiet in the cloud"]]);
});

test("whoever waits for us is never silent: with a question, or after a done nobody said anything about", () => {
  const night = { since: 1, readAt: 600 }, question = { sha: "t", on: { board: "at" } }, tooEarly = { doneTooEarly: true } as const;
  for (const [cloud, said] of [[{}, parked], [{ question }, parked], [{ question: { ...question, sha: "s", answerNumber: 1 } }, parked], [{}, done], [{}, tooEarly], [{ question, returned: [{ about: "conflict", tip: "t" }] }, done]] as [Partial<CloudRun>, Partial<CloudReport>][])
    expect(silent(cloud, night, said)).toBeUndefined();
  expect(silent({ question: { ...question, answerNumber: 1 } }, night, parked)).toBe("nudge");
  expect(silent({ returned: [{ about: "done", tip: "t", message: "d" }] }, night, tooEarly)).toBe("nudge");
});

test("a person hears what the worker was told once at another commit, except what it settles by itself", () => {
  const back = (about: "conflict" | "moved", tip: string) => ({ about, tip }), run = { branch: "", returned: [back("conflict", "s"), back("moved", "s")] };
  expect([whoHears(run, back("conflict", "t")), whoHears(run, back("moved", "t")), whoHears({ branch: "" }, back("conflict", "t"))]).toEqual(["person", "worker", "worker"]);
  expect(whoHears({ ...run, leaves: { by: NOW, why: "stopped" } }, back("conflict", "t"))).toBe("nobody");
});

test("a quiet Codex worker is told once origin was read after its twenty minutes, also when a tick looked during an outage", () => {
  const worker = { ...row({}), host: "codex" as const, sentAt: 0 }, news = (readAt: number, looked: { at: number; readAt?: number }) =>
    cloudNews(worker, { tip: "b", readAt: readAt * MINUTE }, { at: looked.at * MINUTE, ...(looked.readAt !== undefined && { readAt: looked.readAt * MINUTE }), now: 60 * MINUTE });
  const quiet = "alpha execute 2 has been quiet in the cloud";
  expect([news(19, { at: 10 }), news(20, { at: 10 })]).toEqual([undefined, quiet]);
  expect([news(40, { at: 30, readAt: 19 }), news(40, { at: 41, readAt: 40 })]).toEqual([quiet, undefined]);
});
