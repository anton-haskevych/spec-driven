import { expect } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { readReservations } from "../crew/machine-participants";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { phaseProgress } from "../crew/worker-progress";
import { readLocalPlans } from "../plan/read-plans";
import { codexOn } from "./crew-native-fixture";
import { unwrap } from "./crew-tick-fixture";
import { controllerToken, newRunFile } from "../crew/run-state";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { nativeCrew } from "../runtime/codex/native-crew";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { withSessionHost } from "../runtime/crew-host";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { LOCAL_CODEX } from "../runtime/sessions";
import { boardInputs, readyRow, specFixture } from "./board-factories";
import { nativeThread } from "./codex-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { tickPorts } from "./crew-tick-fast";
import { phaseState } from "./factories";
import { fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { withSettings } from "./tree";

// "placed": the launcher died while it asked Codex for a thread.
// "named": it had saved the thread, and stopped before the first message.
const STAGES = ["placed", "named"] as const;
type StoppedAt = typeof STAGES[number];

const HEAD = "a".repeat(40);
const STARTED = "Fri Dec 18 20:30:01 2026";

// One crew seen from two processes: the launcher that stops and the overseer that ticks after it.
function unsentCrew(path: string, stoppedAt: StoppedAt, revision: string) {
  mkdirSync(path, { recursive: true });
  const root = realpathSync(path), common = join(root, ".git"), lane = join(root, "lane");
  mkdirSync(join(lane, ".git"), { recursive: true });
  withSettings({ write(file, text) {
    mkdirSync(dirname(join(lane, file)), { recursive: true });
    writeFileSync(join(lane, file), text);
  } });
  const state = { child: false, head: HEAD, inputs: 0, stop: () => {} };
  const file = join(common, "spec-board/crew/run.md");
  const record = fakeRecord();
  seedRecord(record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", [phaseDoc()], { status: "active" }) });
  record.fetchTip();
  const board = { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record) }) };
  const deps = Object.assign(fastCrewDeps(root, { env: { CODEX_THREAD_ID: "controller" },
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    observeBoard: async () => ({ ok: true, value: boardInputs([specFixture("alpha", { phases: [phaseState()] })], { sessions: { ok: true, value: [] } }) }),
    gitAnswers: [
      [["git", "status", "--porcelain"], {}],
      [["git", "remote", "get-url", "origin"], { code: 2 }],
      [["git", "branch", "--show-current"], { stdout: "feat/alpha" }],
      [["git", "ls-remote", "origin", "refs/spec-claims/alpha/1"], {}],
      [["git", "ls-remote", "origin", "refs/heads/feat/alpha"], {}],
      [["git", "rev-list", "--no-merges", "HEAD", "--not", "--remotes=origin"], {}],
    ] }), { seams: board });
  const { run } = deps.runner;
  deps.runner.run = (argv, options) => {
    const ok = (stdout: string) => ({ code: 0, stderr: "", stdout });
    if (argv[0] === "ps") return ok([process.pid, ...(state.child ? [123] : [])].map(pid => pid + " 100 1 " + STARTED).join("\n"));
    if (options?.cwd === lane && argv.includes("HEAD") && argv.length === 3) return ok(state.head);
    if (options?.cwd === lane && argv.includes("--show-toplevel") && argv.includes("--git-common-dir")) return ok(lane + "\n" + common + "\n");
    return run(argv, options);
  };
  let name = stoppedAt === "named" ? "alpha execute 1" : undefined;
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    const ok = (value: unknown) => ({ ok: true as const, value });
    const thread = { ...nativeThread("worker", lane).thread, name, turns: [], status: { type: "idle" } };
    if (params.threadId === "controller") return ok({ thread: { ...nativeThread("controller", root).thread, status: { type: "active", activeFlags: [] } } });
    if (method === "thread/start") {
      if (stoppedAt === "placed") { state.stop(); return new Promise<never>(() => {}); }
      name = undefined;
      return ok({ cwd: lane, thread: { ...thread, name } });
    }
    if (method === "thread/read") return ok({ thread });
    if (method === "thread/name/set") { name = String(params.name); state.stop(); return ok({}); }
    if (method === "turn/start") state.inputs++;
    return ok({ data: [], nextCursor: null });
  } };
  const host = () => nativeCrew({ own: { source: LOCAL_CODEX, id: "controller" }, cwd: root, revision, rpc });
  deps.hosts.codex = codexOn(rpc);
  const command = (words: string[], act: () => Promise<string>) => withSessionHost(host(), () => dispatchLegacy(root, words, deps.runner, act, { refusal: "none" }));
  const ports = tickPorts({ ready: [readyRow()] }, []);
  return { file, common, lane, state, launched: ports.calls.launched, rows: () => readReservations(common),
    launch: () => command(["crew", "launch"], () => stoppedAt === "named" ? stopAfterSaving(root, deps, lane) : crewLaunch(root, ["execute", "alpha", "1"], deps,
      async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: lane } }))),
    tick: () => command(["crew", "tick"], () => {
      const control = controllerToken(readFileSync(file, "utf8"));
      return crewTick(root, control ? ["--controller", control] : [], deps, ports.fake);
    }) };
}

// The session was saved, then somebody took the phase before the first message went out.
async function stopAfterSaving(root: string, deps: ReturnType<typeof fastCrewDeps>, lane: string) {
  const store = unwrap(runFileStore(root, deps.runner));
  const attempt = unwrap(await admitBackground(store, deps, store.read()!, { kind: "execute", spec: "alpha", id: "1" }));
  const progress = phaseProgress(readLocalPlans(lane, deps, deps.now()), "alpha", "1");
  const saved = unwrap(await attempt.bind(lane, { head: HEAD, branch: "feat/alpha", hold: false, progress })) && await attempt.saveRoot("worker", "d".repeat(64));
  attempt.unsent();
  return saved ? "stopped" : "not saved";
}

// Runs in the process that stops.
export async function stopUnsentLaunches(root: string) {
  for (const stage of STAGES) {
    const crew = unsentCrew(join(root, stage), stage, "sha256:" + "a".repeat(64));
    mkdirSync(dirname(crew.file), { recursive: true });
    writeFileSync(crew.file, newRunFile({ runner: "anton", started: "then", overseer: "codex-controller", caps: { workers: 1, babysitters: 1 } }));
    const stopped = Promise.withResolvers<string>();
    crew.state.stop = () => stopped.resolve("no reply");
    const text = await Promise.race([crew.launch(), stopped.promise]);
    if (crew.state.inputs || crew.rows()?.length !== 1) throw Error("not an unsent launch: " + text);
  }
}

// The ticking session runs a newer release than the launcher did.
export async function releasesUnsentLaunches(root: string) {
  for (const stage of STAGES) {
    const crew = unsentCrew(join(root, stage), stage, "sha256:" + "b".repeat(64));
    const held = crew.rows();
    expect(held).toMatchObject([{ state: "outcome-unknown", ...(stage === "named" && { session: { id: "worker" } }) }]);
    const holds = async (why: string) => {
      expect(await crew.tick(), why).toContain("Dispatch unconfirmed");
      expect(crew.rows(), why).toEqual(held);
      expect(crew.launched, why).toEqual([]);
    };
    crew.state.child = true;
    await holds("a process of the launcher is still running");
    crew.state.child = false;
    crew.state.head = "c".repeat(40);
    await holds("somebody committed in its folder");
    crew.state.head = HEAD;
    const claim = join(crew.common, "spec-board/claims/alpha#1.json");
    mkdirSync(dirname(claim), { recursive: true });
    writeFileSync(claim, JSON.stringify({ spec: "alpha", phase: "1", sessionId: "other", workspace: crew.lane, claimedAt: "now" }));
    await holds("another session took the phase");
    rmSync(claim);
    expect(await crew.tick()).toContain("Released interrupted preparation: alpha execute 1");
    expect(crew.rows()).toEqual([]);
    expect(crew.launched).toEqual(["alpha 1"]);
  }
}
