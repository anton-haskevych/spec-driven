import * as records from "../crew/machine-participants";
import { expect, spyOn, test } from "bun:test";
import { LOCAL_CODEX } from "../runtime/sessions";
import { withSessionHost } from "../runtime/crew-host";
import { machineIndex } from "../crew/machine-index";
import { jobInventory } from "../runtime/claude/job-inventory";
import { mkdirSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { readReservations } from "../crew/machine-participants";
import { launchCommand } from "../commands/launch";
import { startIndependent, releaseIndependent } from "../crew/independent";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { newRunFile, withLaunched } from "../crew/run-state";
import { ordinaryRoster } from "../sessions/capacity-roster";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN } from "./crew-tick-fast";
import { createTree } from "./tree";

test("cold admission counts current executions across projects independently of historical rows", async () => {
  const tree = createTree("ordinary-machine-");
  try {
    const root = realpathSync(tree.root);
    const caps = { workers: 6, babysitters: 1 };
    const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps });
    const entries = Array.from({ length: 38 }, (_, i) => ({ id: "job" + i, title: "old execute " + (i + 1), at: "then" }));
    tree.write(".git/spec-board/crew/run.md", withLaunched(run, entries));
    tree.write(".git/spec-board/crew/boot.md", "old");
    mkdirSync(join(root, ".git/spec-board/crew/pages"));
    const jobs = entries.slice(0, 7).map(({ id, title }, i) =>
      agent(id, i < 3 ? "done" : i < 5 ? "stopped" : i === 5 ? "blocked" : "unknown", title));
    jobs.push(agent("outside", "working", "other execute 1"));
    const deps = fastCrewDeps(root, { env, agents: () => ordinaryRoster(JSON.stringify(jobs)),
      machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    const file = runFileStore(root, deps.runner, "new");
    if (!file.ok) throw Error(file.reason);
    const text = newRunFile({ runner: "anton", started: "now", overseer: OWN, caps, spec: "new" });
    file.value.write(text);
    const reserve = (id: string) => admitBackground(file.value, deps, text, { kind: "execute", spec: "new", id });
    expect((await reserve("1")).ok).toBeTrue();
    const reads = spyOn(records, "participants");
    try {
      expect((await reserve("2")).ok).toBeTrue();
      expect(reads).toHaveBeenCalledTimes(2);
    } finally { reads.mockRestore(); }
    expect((await reserve("3")).ok).toBeTrue();
    expect(await reserve("4")).toMatchObject({ ok: false, reason: expect.stringContaining("machine capacity reached") });
    jobs.pop();
    deps.agents = () => ordinaryRoster("[{}]");
    expect((await reserve("4")).ok).toBeFalse();
    deps.agents = () => ordinaryRoster(JSON.stringify(jobs));
    expect((await reserve("4")).ok).toBeTrue();
  } finally { tree.cleanup(); }
});

test("targeted terminal launch reserves before placement and binds the new session", async () => {
  const tree = createTree("ordinary-launch-");
  try {
    const root = realpathSync(tree.root);
    mkdirSync(join(root, ".git"));
    const crew = fastCrewDeps(root, { env, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
    const file = () => readReservations(join(root, ".git"));
    const command = await launchCommand(root, ["execute", "work", "2"], {
      env, runner: crew.runner, crew, place: async () => {
        expect(file()).toMatchObject([{ state: "starting" }]);
        return { ok: true, value: { kind: "found", path: root, branch: "feat/work" } };
      },
    });
    const session = command.match(/--session-id ([a-f0-9-]+)/)?.[1];
    expect(session).toBeTruthy();
    expect(file()).toMatchObject([{ state: "outcome-unknown", session: { id: session } }]);
    const worker = { ...crew, env: { CLAUDE_CODE_SESSION_ID: session } };
    expect((await startIndependent(root, worker, "work", "2", true)).ok).toBeTrue();
    expect((await startIndependent(root, crew, "work", "2", true)).ok).toBeFalse();
    expect(await releaseIndependent(root, worker, "work", ["2"])).toBeTrue();
    expect(file()).toEqual([]);
  } finally { tree.cleanup(); }
});

test("Claude metadata retains processless jobs across restart and rejects a different home and mismatched identity", () => {
  const tree = createTree("job-home-");
  try {
    const root = realpathSync(tree.root);
    const home = join(root, ".claude");
    mkdirSync(join(home, "jobs/00000001/tmp"), { recursive: true });
    const id = "a1234567";
    const job = { sessionId: id + "-1234-4567-8912-123456789abc", name: "alpha execute 1", cwd: "/missing", state: "blocked" };
    const save = (value: typeof job) => tree.write(".claude/jobs/" + id + "/state.json", JSON.stringify(value));
    const inventory = () => jobInventory(home, home, fastCrewDeps(root).runner);
    expect(inventory()).toEqual({ ok: true, value: [] });
    for (const state of ["working", "blocked", "working", "done", "stopped", "failed"]) {
      save({ ...job, state });
      const owningRoster = ordinaryRoster(JSON.stringify([{ ...job, state, id, kind: "background" }]));
      expect(inventory()).toEqual(owningRoster);
    }
    save({ ...job, state: "failed" });
    expect(inventory()).toMatchObject({ value: [{ state: "failed" }] });
    expect(jobInventory(root, home, fastCrewDeps(root).runner).ok).toBeFalse();
    const file = save({ ...job, sessionId: crypto.randomUUID() });
    expect(inventory().ok).toBeFalse();
    unlinkSync(file);
    expect(inventory()).toEqual({ ok: true, value: [] });
  } finally { tree.cleanup(); }
});

test("a claim arriving during placement prevents dispatch without changing the owner", async () => {
  const tree = createTree("changed-owner-");
  try {
    const root = realpathSync(tree.root);
    const machine = { automatic: true, host: "mac", directory: () => join(root, "machine") };
    const deps = fastCrewDeps(root, { env, machine });
    const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } });
    tree.write(".git/spec-board/crew/run.md", run);
    const file = runFileStore(root, deps.runner);
    if (!file.ok) throw Error(file.reason);
    const saved = await admitBackground(file.value, deps, run, { kind: "execute", spec: "one", id: "2" });
    if (!saved.ok) throw Error(saved.reason);
    const owner = JSON.stringify({ spec: "one", phase: "2", sessionId: "peer", workspace: root, claimedAt: "now" });
    const path = tree.write(".git/spec-board/claims/one#2.json", owner);
    expect(await saved.value.bind(root)).toBeFalse();
    expect(readFileSync(path, "utf8")).toBe(owner);
  } finally { tree.cleanup(); }
});

test("cold Codex cannot adopt a readable empty home as proof that earlier Claude work drained", async () => {
  const tree = createTree("empty-source-");
  try {
    const root = realpathSync(tree.root);
    const home = join(root, ".claude");
    const directory = join(root, "machine");
    mkdirSync(home);
    const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } });
    tree.write(".git/spec-board/crew/run.md", withLaunched(run, [{ id: "a1234567", title: "old execute 1", at: "then" }]));
    const own = { source: LOCAL_CODEX, id: crypto.randomUUID() };
    const deps = fastCrewDeps(root, { env: { CODEX_THREAD_ID: own.id }, claudeHome: home,
      machine: { host: "mac", automatic: true, directory: () => directory, inventory: () => ({ ok: true, value: [] }) } });
    const start = () => startIndependent(root, deps, "new", "1", true);
    const result = await withSessionHost({ own, sessions: [], revision: "sha256:" + "a".repeat(64) }, start);
    expect(result.ok).toBeFalse();
    expect(machineIndex(directory)).toBeUndefined();
    expect(readReservations(join(root, ".git"))).toEqual([]);
  } finally { tree.cleanup(); }
});

test("a stopped worker frees the last crew and machine slot but its target and receipt survive", async () => {
  const tree = createTree("retained-job-");
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    const job = { ...agent("old", "working", "held execute 1"), cwd: root };
    const jobs = Array.from({ length: 5 }, (_, i) => agent("busy" + i, "working", "elsewhere execute " + (i + 1)));
    const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: jobs }),
      machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
    let text = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } });
    tree.write(".git/spec-board/crew/run.md", text);
    const store = runFileStore(root, deps.runner);
    if (!store.ok) throw Error(store.reason);
    const reserve = (spec: string) => admitBackground(store.value, deps, text, { kind: "execute", spec, id: "1" });
    const old = await reserve("held");
    if (!old.ok) throw Error(old.reason);
    expect(await old.value.bind(job.cwd)).toBeTrue();
    jobs.push(job);
    expect(await old.value.receipt("old")).toBeTrue();
    text = withLaunched(text, [{ id: "old", title: "held execute 1", at: "then" }]);
    store.value.write(text);
    const before = readReservations(common);
    const returning = () => startIndependent(root, { ...deps, env: { CLAUDE_CODE_SESSION_ID: job.sessionId } }, "held", "1", true);
    expect((await returning()).ok).toBeTrue();
    job.state = "blocked";
    expect((await reserve("next")).ok).toBeFalse();
    job.state = "failed";
    expect((await reserve("held")).ok).toBeFalse();
    expect((await reserve("next")).ok).toBeTrue();
    job.state = "working";
    expect((await returning()).ok).toBeFalse();
    expect((await reserve("another")).ok).toBeFalse();
    job.state = "failed";
    jobs.shift();
    expect((await reserve("another")).ok).toBeFalse();
    expect(readReservations(common)).toMatchObject([...(before ?? []), { state: "starting" }]);
  } finally { tree.cleanup(); }
});
