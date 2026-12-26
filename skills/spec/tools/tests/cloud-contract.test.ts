import { expect, test } from "bun:test";
import { runAction } from "../core/run-action";
import { launch } from "../crew/actions/launch";
import { workerRow } from "../crew/actions/worker-row";
import { carryAll } from "../crew/actions/carry-cloud";
import { workerPorts, knownWorker } from "../crew/worker-ports";
import { cloudHost } from "../runtime/claude/cloud-host";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { fastCrewDeps } from "./crew-fake-deps";
import { workerInTheCloud } from "./simulator/cloud";
import { cloudPorts } from "./simulator/cloud-ports";
import { tasksOf } from "./simulator/cloud-world";
import { ALPHA, story } from "./simulator/story";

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
