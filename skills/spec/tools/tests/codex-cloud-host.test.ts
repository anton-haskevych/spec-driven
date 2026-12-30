import { expect, test } from "bun:test";
import { admitAndLaunch } from "../crew/actions/tick";
import { workerPorts } from "../crew/worker-ports";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewsInMemory } from "./simulator/crews-in-memory";

const id = "0194b080-915a-7d57-a528-98717d2de633";
const run = { id: "run", project: "p", commonDir: "/repo/.git", overseer: "owner", runner: "me", state: "running" as const, workers: 1, babysitters: 0, startedAt: 0 };
const request = { title: "tags execute 1", cwd: "/repo", prompt: "Build" };

function pipe() {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  return { bytes: stream.readable, write: (line: string) => writer.write(new TextEncoder().encode(line)), close: () => writer.close() };
}

const receipt = JSON.stringify({ type: "thread.started", thread_id: id }) + "\n";
const accepted = '{"type":"turn.started"}\n';

function launching() {
  let claimed = false;
  const store = crewsInMemory({ runs: [run] }, () => !claimed ? [] : [{ project: "p", spec: "tags", phase: "1", session: "cloud-1a2b3c4d", person: "me", machine: "here", cwd: request.cwd, takenAt: "2026-12-26" }]);
  const deps = fastCrewDeps(request.cwd);
  let issues = 0;
  const pipeOut = pipe(), errors = pipe();
  deps.hosts["codex-cloud"] = codexCloudHost(() => {
    issues++;
    return { stdout: pipeOut.bytes, stderr: errors.bytes, exited: Promise.resolve(1), interrupt() {}, disconnect() {} };
  });
  const ports = workerPorts({ deps, store, folderOf: () => request.cwd, foundInPlan: () => ({ doneTasks: [] }) });
  const workers = { me: "sender", isGone: () => true, now: () => 42, hostOf: ports.hostOf,
    place: async () => { claimed = true; return { ok: true as const, value: { cwd: request.cwd } }; },
    request: async () => ({ ok: true as const, value: request }), instructionsFor: () => ({ ok: true as const, value: { ids: [], lines: [] } }) };
  const launch = admitAndLaunch({ store, workers, by: "owner" }, () => ({ id: "1a2b3c4d-0", project: "p", host: "codex", run: "run", cloud: true,
    kind: "execute", spec: "tags", target: "1", title: request.title, sender: "sender", previous: undefined }));
  if (launch.kind !== "admitted") throw Error(launch.reason);
  return { ...pipeOut, errors, ports, async close() { await errors.close(); await pipeOut.close(); }, store, issues: () => issues, result: launch.result, row: () => store.read().workers[0]! };
}

for (const success of [false, true]) test("receipt is durable before acceptance, then " + (success ? "accepted" : "disconnected"), async () => {
  const f = launching();
  await f.write(receipt.slice(0, -6));
  expect(f.row().cloud?.session).toBeUndefined();
  await f.write(receipt.slice(-6));
  await f.write("\n");
  expect(f.row()).toMatchObject({ state: "uncertain", sentAt: 42, session: "cloud-1a2b3c4d", cloud: { session: id } });
  if (success) await f.write(accepted);
  await f.close();
  expect((await f.result).kind).toBe(success ? "finished" : "waiting");
  expect(f.row().cloud?.session).toBe(id);
  expect(f.store.read().claims[0]?.session).toBe(f.row().session);
  expect(f.issues()).toBe(1);
});

for (const when of ["before receipt", "before acceptance", "concurrent arrival"]) test("launch race " + when, async () => {
  const f = launching();
  if (when === "before acceptance") await f.write(receipt);
  await f.write("\n");
  const row = f.row(), cloud = row.cloud!;
  const current = when === "concurrent arrival" ? { ...row, state: "started" as const, cloud: { ...cloud, carried: "c1" } }
    : { ...row, cloud: { ...cloud, turn: "next", session: "replacement" } };
  f.store.change(all => ({ ok: true, value: { ...all, workers: [current] } }));
  if (when !== "before acceptance") await f.write(receipt);
  await f.write(accepted);
  await f.close();
  await f.result;
  expect(f.row()).toEqual(when === "concurrent arrival" ? { ...current, cloud: { ...current.cloud, session: id } } : current);
  expect(f.issues()).toBe(1);
});

test("an accepted launch reports only its current turn's wait even without a readable branch", async () => {
  const f = launching();
  await f.write(receipt + accepted);
  expect((await f.result).kind).toBe("finished");
  const notice = "Error: Cloud thread " + id + " is waiting for approval or user input. Open it in an interactive client to continue.\n";
  await f.errors.write(notice);
  await f.errors.write("\n");
  const [reading] = await f.ports.hostOf(f.row()).list([{ id: f.row().session!, title: request.title }]);
  expect(reading?.waitingFor).toContain(id);
  const next = { ...f.row(), cloud: { ...f.row().cloud!, turn: "next", waitingFor: "next wait" } };
  f.store.change(all => ({ ok: true, value: { ...all, workers: [next] } }));
  await f.write('{"type":"turn.completed"}\n');
  await f.close();
  expect(f.row()).toEqual(next);
});

test("a declined gate, a synthetic id and running-only steering start no client", async () => {
  let calls = 0;
  const host = codexCloudHost(() => { calls++; throw Error("unexpected client"); });
  const refuse = async () => "ownership changed";
  expect((await host.start(request, refuse)).kind).toBe("not-started");
  const message = { text: "Hello", resume: true };
  const issue = async (_: object, send: () => void) => { send(); return undefined; };
  expect((await host.send({ id, title: "" }, message, refuse)).kind).toBe("not-delivered");
  expect((await host.send({ id: "cloud-aabbccdd", title: "" }, message, issue)).kind).toBe("not-delivered");
  expect((await host.send({ id, title: "" }, { ...message, resume: false }, issue)).kind).toBe("not-delivered");
  expect(calls).toBe(0);
});

test("a branch UUID cannot supply a missing address or redirect a resume", async () => {
  const f = launching();
  await f.write(receipt);
  await f.close();
  await f.result;
  const other = "0194b080-915a-7d57-a528-98717d2de634";
  const deps = fastCrewDeps(request.cwd), calls: string[][] = [];
  deps.hosts["codex-cloud"] = codexCloudHost(argv => {
    calls.push(argv);
    return { stdout: new Blob([receipt.replace(id, other), accepted]).stream(), stderr: new Blob([]).stream(),
      exited: Promise.resolve(0), interrupt() {}, disconnect() {} };
  });
  const ports = workerPorts({ deps, store: f.store, folderOf: () => request.cwd, foundInPlan: () => ({ doneTasks: [] }),
    sight: { branch: () => ({ ok: true, value: { tip: "a1", readAt: 50 } }),
      commits: () => ({ ok: true, value: [{ sha: "a1", subject: "", body: "", notes: [{ name: "Spec-Session", value: other }] }] }) } });
  const current = f.row(), missing = ports.hostOf({ ...current, cloud: { branch: current.cloud!.branch } });
  expect(await missing.find(request, true)).toEqual({ kind: "found", worker: { id: "" } });
  const send = (host: typeof missing) => host.send({ id: current.session!, title: current.title }, { resume: true, text: "Reply" }, async (_, issue) => void issue());
  expect((await send(missing)).kind).toBe("not-delivered");
  expect((await send(ports.hostOf(current))).kind).toBe("uncertain");
  expect(calls).toEqual([["codex", "exec", "resume", "--cloud", "--json", id, "-"]]);
});
