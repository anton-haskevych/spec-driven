import { expect, test } from "bun:test";
import { observedCloud } from "../crew/cloud-observer";
import type { PushedBranch } from "../crew/rules/cloud-times";
import type { CloudCommit } from "../crew/rules/cloud-report";
import type { Worker } from "../crew/rules/crews";
import { cloudHost } from "../runtime/claude/cloud-host";

// What a cloud worker's commits say about it, and when saying nothing means something.

const MINUTE = 60_000;
const worker: Worker = { id: "1a2b3c4d-0", project: "p", host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 0, sentAt: 0, state: "started", session: "cloud-1a2b3c4d", cloud: { branch: "cloud/tags-1-1a2b3c4d", base: "c0" } };
const commit = (sha: string, body: string, ...notes: [string, string][]): CloudCommit => ({ sha, subject: sha, body, notes: notes.map(([name, value]) => ({ name, value })) });
const START = commit("c1", "", ["Spec-Session", "cse_01AbC"]);

function look(branch: PushedBranch, commits: CloudCommit[] = [START], row: Partial<Worker> = {}) {
  const asked: (readonly string[])[] = [];
  const host = cloudHost({ terminal: async () => { throw Error("nobody is started here"); }, run: async (argv) => { asked.push(argv); return { code: 0, stdout: "Sent to cloud session.", stderr: "" }; } });
  return { asked, ...observedCloud(host, { ...worker, ...row }, { branch: () => ({ ok: true, value: branch }), commits: () => ({ ok: true, value: commits }) }) };
}
const isRunning = async (...given: Parameters<typeof look>) => { const [{ facts } = { facts: undefined }] = await look(...given).list([{ id: "cloud-1a2b3c4d", title: "" }]); return facts?.runtime === "claude-cloud" && facts.pushes === "recent"; };

test("nobody heard its id at the start: its first commit has it, as Claude's commands take it", async () => {
  const seen = look({ tip: "c1", since: 1, readAt: 2 });
  expect(await seen.find({ title: "", cwd: "" }, true)).toEqual({ kind: "found", worker: { id: "session_01AbC" } });
  expect((await seen.send({ id: "cloud-1a2b3c4d", title: "" }, { text: "Message 1", resume: false }, async (_, issue) => void issue())).kind).toBe("delivered");
  expect(seen.asked).toEqual([["claude", "-p", "Message 1", "--cloud", "session_01AbC"]]);
  expect(await look({ tip: "c0", since: 1, readAt: 2 }).send({ id: "", title: "" }, { text: "x", resume: false }, async () => undefined)).toMatchObject({ kind: "not-delivered" });
});

test("it is quiet 45 minutes after its last push, by the last look at origin and not by the clock", async () => {
  const pushed = (readAt: number) => ({ tip: "c1", since: 10 * MINUTE, readAt });
  expect([await isRunning(pushed(54 * MINUTE)), await isRunning(pushed(55 * MINUTE))]).toEqual([true, false]);
  // Nothing but the commit it was cut from: its machine may not have come up.
  const base = (readAt: number) => ({ tip: "c0", since: 10 * MINUTE, readAt });
  expect([await isRunning(base(14 * MINUTE)), await isRunning(base(15 * MINUTE))]).toEqual([true, false]);
  // A message it was sent since then gives it time again.
  expect(await isRunning(pushed(55 * MINUTE), [START], { sentAt: 20 * MINUTE })).toBeTrue();
});

test("one that waits for an answer is not quiet, and one that was told something about its \"done\" is", async () => {
  const hoursLater = { tip: "c2", since: MINUTE, readAt: 600 * MINUTE };
  const parked = [START, commit("c2", "Which one?", ["Spec-State", "parked"])], done = [START, commit("c2", "12 pass", ["Spec-State", "done"])];
  expect([await isRunning(hoursLater, parked), await isRunning(hoursLater, done)]).toEqual([true, true]);
  expect(await isRunning(hoursLater, done, { cloud: { ...worker.cloud!, returned: [{ about: "conflict", tip: "c2", message: "d1" }] } })).toBeFalse();
});
