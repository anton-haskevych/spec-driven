import { expect, test } from "bun:test";
import { cloudOn } from "../commands/crew/worker-hosts";
import { knownWorker } from "../crew/worker-identity";
import { workerPorts } from "../crew/worker-ports";
import { arrived } from "../crew/rules/worker-life";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewsInMemory } from "./simulator/crews-in-memory";
import type { PushedBranch } from "../crew/rules/cloud-times";
import type { CloudCommit } from "../crew/rules/cloud-report";
import type { Worker } from "../crew/rules/crews";
import type { SendGate } from "../runtime/worker-host";

const MINUTE = 60_000;
const worker: Worker = { id: "1a2b3c4d-0", project: "p", host: "claude", kind: "execute", spec: "tags", target: "1", title: "tags execute 1", madeAt: 0, sentAt: 0, state: "started", session: "cloud-1a2b3c4d", cloud: { branch: "cloud/tags-1-1a2b3c4d", base: "c0" } };
const commit = (sha: string, body: string, ...notes: [string, string][]): CloudCommit => ({ sha, subject: sha, body, notes: notes.map(([name, value]) => ({ name, value })) });
const START = commit("c1", "", ["Spec-Session", "cse_01AbC"]);

function look(branch: PushedBranch, commits: CloudCommit[] = [START], row: Partial<Worker> = {}) {
  const asked: (readonly string[])[] = [], homes: unknown[] = [];
  const deps = fastCrewDeps("/repo", { cloudAt: home => cloudOn({}, {
    async run(argv, options) {
      asked.push(argv);
      homes.push(options.env?.CLAUDE_CONFIG_DIR);
      return { text: "", end: "too long" };
    },
  }, { async run(argv, options) {
    asked.push(argv);
    homes.push(options?.env?.CLAUDE_CONFIG_DIR);
    return { code: 0, stdout: "Sent to cloud session.", stderr: "" };
  } }, home) });
  const current = { ...worker, launch: { home: "/other" }, ...row };
  const store = crewsInMemory({ runs: [], workers: [current] }, () => []);
  const ports = workerPorts({ deps, store, folderOf: () => "/repo", foundInPlan: () => ({ doneTasks: [] }),
    sight: { branch: () => ({ ok: true, value: branch }), commits: () => ({ ok: true, value: commits }) } });
  return { asked, homes, current, ports, ...ports.hostOf(current) };
}
const isRunning = async (...given: Parameters<typeof look>) => { const [{ facts } = { facts: undefined }] = await look(...given).list([{ id: "cloud-1a2b3c4d", title: "" }]); return facts?.runtime === "claude-cloud" && facts.pushes === "recent"; };

const issue: SendGate<unknown> = async (_, send) => void send();
const refuse = async () => "ownership changed";
const request = { cwd: "/repo", title: worker.title, prompt: "Build" };
const message = { text: "Message 1", resume: false };

test("a lost launch reply is recovered on the same claim and account without launching twice", async () => {
  const seen = look({ tip: "c1", since: 1, readAt: 2 }, [START], { state: "uncertain" });
  const known = knownWorker(seen.current);
  expect((await seen.start(request, refuse)).kind).toBe("not-started");
  expect((await seen.send(known, message, refuse)).kind).toBe("not-delivered");
  expect(seen.asked).toEqual([]);
  expect((await seen.start(request, issue)).kind).toBe("uncertain");
  const found = await seen.find(request, true);
  if (found.kind !== "found") throw Error(found.kind);
  const row = arrived(seen.current, found.worker);
  expect(row.session).toBe("cloud-1a2b3c4d");
  expect(row.cloud?.session).toBe("session_01AbC");
  expect((await seen.ports.hostOf(row).send(knownWorker(row), message, issue)).kind).toBe("delivered");
  expect(seen.homes).toEqual(["/other", "/other"]);
  expect(seen.asked).toEqual([["claude", "--permission-mode", "auto", "--cloud", "Build"], ["claude", "-p", "Message 1", "--cloud", "session_01AbC"]]);
});

test("a worker without a launch receipt can be reached through its first push", async () => {
  const seen = look({ tip: "c1", since: 1, readAt: 2 });
  await seen.send(knownWorker(worker), message, issue);
  expect(seen.asked).toEqual([["claude", "-p", "Message 1", "--cloud", "session_01AbC"]]);
  expect((await look({ tip: "c0", readAt: 2 }).send(knownWorker(worker), message, issue)).kind).toBe("not-delivered");
});

test("activity is separate from a valid provider address or proof that the launcher exited", async () => {
  const seen = look({ tip: "c1", readAt: 2 }, [commit("c1", "", ["Spec-Session", "cloud-1a2b3c4d"])]);
  expect(await seen.find(request, true)).toEqual({ kind: "found", worker: { id: "" } });
  expect((await seen.send(knownWorker(worker), message, issue)).kind).toBe("not-delivered");
  expect(seen.asked).toEqual([]);
  const late = look({ tip: "c0", readAt: 16 * MINUTE }, [], { state: "uncertain" });
  expect((await late.find(request, false)).kind).toBe("unknown");
  expect((await late.find(request, true)).kind).toBe("absent");
  const codex = look({ tip: "c0", readAt: 16 * MINUTE }, [], { host: "codex", state: "uncertain" });
  expect((await codex.find(request, true)).kind).toBe("unknown");
});

test("only a possible delivery after its original boundary confirms a numbered answer", async () => {
  const park = commit("p", "Which?", ["Spec-State", "parked"]);
  const old = commit("x", "", ["Spec-Ack", "9"]);
  const commits = [START, park, old];
  const lookup = async (number: number, boundary: string) => {
    const attempt = { number, boundary, resume: true, input: "", turns: "" };
    const seen = look({ tip: commits.at(-1)!.sha, readAt: 2 }, commits, { message: attempt, cloud: { ...worker.cloud!, lastNumber: number } });
    return (await seen.findSend(knownWorker(worker), attempt)).kind;
  };
  expect(await lookup(1, "p")).toBe("unknown");
  expect(await lookup(9, "x")).toBe("unknown");
  commits.push(commit("y", "", ["Spec-Ack", "9"]));
  expect(await lookup(9, "missing")).toBe("unknown");
  expect(await lookup(9, "x")).toBe("found");
});

test("it is quiet 45 minutes after its last push, by the last look at origin and not by the clock", async () => {
  const pushed = (readAt: number) => ({ tip: "c1", since: 10 * MINUTE, readAt });
  expect([await isRunning(pushed(54 * MINUTE)), await isRunning(pushed(55 * MINUTE))]).toEqual([true, false]);
  const base = (readAt: number) => ({ tip: "c0", since: 10 * MINUTE, readAt });
  expect([await isRunning(base(14 * MINUTE)), await isRunning(base(15 * MINUTE))]).toEqual([true, false]);
  expect(await isRunning(pushed(55 * MINUTE), [START], { sentAt: 20 * MINUTE })).toBeTrue();
});

test("one that waits for an answer is not quiet, and one that was told something about its \"done\" is", async () => {
  const hoursLater = { tip: "c2", since: MINUTE, readAt: 600 * MINUTE };
  const parked = [START, commit("c2", "Which one?", ["Spec-State", "parked"])], done = [START, commit("c2", "12 pass", ["Spec-State", "done"])];
  expect([await isRunning(hoursLater, parked), await isRunning(hoursLater, done)]).toEqual([true, true]);
  expect(await isRunning(hoursLater, done, { cloud: { ...worker.cloud!, returned: [{ about: "conflict", tip: "c2", message: "d1" }] } })).toBeFalse();
});
