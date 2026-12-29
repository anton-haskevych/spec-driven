import { expect, test } from "bun:test";
import { cloudPorts as productionPorts } from "../commands/crew/cloud-ports";
import { workerWorld } from "../commands/crew/worker-observation";
import { planning } from "../plan/intents";
import { tickPlan } from "../plan/ops/tick";
import { phaseDocPath } from "../plan/kinds";
import { fakeChanges, seedRecord } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { inCloud } from "./cloud-in-hub";
import { runAction } from "../core/run-action";
import { launch } from "../crew/actions/launch";
import { workerRow } from "../crew/actions/worker-row";
import { carryAll } from "../crew/actions/carry-cloud";
import { workerPorts } from "../crew/worker-ports";
import { knownWorker } from "../crew/worker-identity";
import { cloudHost } from "../runtime/claude/cloud-host";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { fastCrewDeps } from "./crew-fake-deps";
import { workerInTheCloud } from "./simulator/cloud";
import { cloudPorts } from "./simulator/cloud-ports";
import { tasksOf } from "./simulator/cloud-world";
import { ALPHA, story } from "./simulator/story";

test("a stale clone never repeats a tick and another session's pending work cannot authorize delivery", async () => {
  const f = await inCloud();
  try {
    const { crews, deps, record } = f, { id: run, overseer: by } = f.runs()[0]!;
    const tracking = record.tracking, git = deps.runner.run;
    deps.runner.run = (args, opts) => args.join(" ") === "git remote get-url origin" ? { code: 0, stdout: "/origin", stderr: "" } : git(args, opts);
    const confirmed = (both: boolean) => seedRecord(record, {
      [phaseDocPath("alpha", "1")]: phaseDoc({ pr: "A", tasks: [task({ done: true }), task({ id: "1.2", done: both })] }),
    });
    confirmed(false);
    const other = { spec: "alpha", phase: "1", task: "1.2", evidence: "d".repeat(40) + " on origin/feat/test", at: new Date().toISOString(), tree: "other", session: "peer" };
    expect(fakeChanges(record).save({ command: "tick", args: other }, tickPlan(other), planning).kind).toBe("saved");
    const ports = productionPorts({ crews, deps, run, by: by! }, { ...workerPorts(workerWorld(crews, deps)), me: by! });
    const events: string[] = [];
    ports.readBranch = async () => ({ ok: true, value: { tip: "c1", commits: [{ sha: "c1", subject: "done", body: "tests passed",
      notes: [{ name: "Spec-Task", value: "1.1" }, { name: "Spec-State", value: "done" }] }] } });
    ports.land = async () => { events.push("land"); return { kind: "done" }; };
    ports.tick = async () => { events.push("tick"); return undefined; };
    ports.deliver = async () => { events.push("deliver"); return { kind: "done" }; };
    ports.sendSaved = async () => undefined;
    ports.measure = async () => ({});
    ports.removeBranch = async () => ({ ok: true, value: undefined });
    const carry = () => carryAll(ports, { store: crews.store, run, by: by! });
    expect(ports.phases(f.row())?.[0]?.tasks.map(t => t.done)).toEqual([true, true]);
    expect((await carry())[0]?.ran.kind).toBe("waiting");
    expect(events).toEqual([]);
    expect(f.row().state).toBe("started");
    expect(record.tracking).toBe(tracking);
    record.offline = true;
    record.observed = { tip: confirmed(true) };
    expect((await carry())[0]?.ran.kind).toBe("waiting");
    expect(events).toEqual([]);
    record.offline = false;
    await carry();
    expect(events).toEqual(["deliver"]);
    expect(f.row().state).toBe("ended");
  } finally { f.cleanup(); }
});

const thread = "0194b080-915a-7d57-a528-98717d2de633";
const bytes = (text: string) => new Blob([text]).stream();

function pendingLaunch(host: "claude" | "codex") {
  const world = story(), { store, cloud, jobs } = world, by = world.run().overseer!;
  const { itself, row: read } = workerInTheCloud(world, ALPHA, "1"), row = () => read()!;
  const session = host === "codex" ? thread : "session_01Claude";
  store.change(all => ({ ok: true, value: { ...all, workers: [{ ...row(), state: "uncertain", host, cloud: { ...row().cloud!, session, profile: { home: import.meta.dir } } }] } }));
  const attempts: string[] = [];
  const accept = (text: string) => {
    attempts.push(text);
    if (attempts.length === 1) return false;
    itself.told.push(text);
    return true;
  };
  const deps = fastCrewDeps("/repo", { env: { CODEX_HOME: "/replacement" }, now: () => new Date(world.now()) });
  if (host === "claude") deps.hosts["claude-cloud"] = cloudHost({
    terminal: async () => { throw Error("duplicate launch"); },
    async run(argv) {
      expect(argv.at(-1)).toBe(session);
      return accept(argv[2]!) ? { code: 0, stdout: "Sent to cloud session", stderr: "" } : { code: 1, stdout: "", stderr: "Session is busy" };
    },
  });
  else deps.hosts["codex-cloud"] = codexCloudHost((argv, text, _cwd, home) => {
    expect(home).toBe(import.meta.dir);
    expect(argv).toEqual(["codex", "exec", "resume", "--cloud", "--json", session, "-"]);
    const ok = accept(text);
    const events = JSON.stringify({ type: "thread.started", thread_id: session }) + '\n{"type":"turn.started"}\n';
    return { stdout: bytes(ok ? events : ""), stderr: bytes(ok ? "" : "Error: remote thread already has an active turn"),
      exited: Promise.resolve(ok ? 0 : 1), interrupt() {}, disconnect() {} };
  });
  const ports = workerPorts({ deps, store, sight: cloud.sight, folderOf: () => undefined, doneTasks: () => [] });
  async function carry() {
    cloud.round();
    const job = await jobs.start(by, async self => {
      const { hostOf, known, liveness, measure, crews, now } = ports;
      const workers = { hostOf, known, liveness, measure, crews, now, me: self.id };
      const results = await carryAll(cloudPorts(self, { ...world, workers }), { store, by, run: ALPHA });
      expect(results.some(r => r.ran.kind === "failed")).toBeFalse();
    });
    await jobs.finish(job.id);
  }
  return { world, store, cloud, by, row, itself, ports, attempts, session, carry };
}

for (const host of ["claude", "codex"] as const) test(host + " recovers its launch, answers once after busy and delivers the confirmed tip", async () => {
  const { world, store, cloud, by, row, itself, ports, attempts, session, carry } = pendingLaunch(host);
  cloud.act(itself, "asks");
  cloud.round();
  const unexpected = (): never => { throw Error("duplicate launch"); };
  await runAction(workerRow(store, by, row().id), launch({ me: "next", hostOf: ports.hostOf, now: world.now,
    isGone: () => true, place: unexpected, request: unexpected, instructionsFor: unexpected }));
  expect(row()).toMatchObject({ state: "started", cloud: { session } });
  await carry();
  cloud.questions.answer(cloud.questions.open()[0]!);
  await carry();
  expect(row().cloud?.question?.pending).toBeTrue();
  await carry();
  expect(attempts).toEqual([expect.stringMatching(/^Message 1\n[\s\S]*yes to Which one/), attempts[0]!]);
  const pending = row(), attempt = pending.message!;
  expect((await ports.hostOf(pending).findSend(knownWorker(pending), attempt)).kind).toBe("unknown");
  cloud.act(itself, "finishes");
  const tip = cloud.branches.get(pending.cloud!.branch)!;
  cloud.round();
  expect((await ports.hostOf(pending).findSend(knownWorker(pending), attempt)).kind).toBe("found");
  await carry();
  expect(row()).toMatchObject({ state: "ended", cloud: { carried: tip } });
  expect(cloud.delivered.has(row().id + " " + tip)).toBeTrue();
  expect(cloud.ticks().map(t => t.task)).toEqual(tasksOf(world.plan[0]!));
  expect(world.violations).toEqual([]);
});
