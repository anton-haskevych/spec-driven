import * as records from "../crew/machine-participants";
import { expect, spyOn, test } from "bun:test";
import { LOCAL_CODEX } from "../runtime/sessions";
import { withSessionHost } from "../runtime/crew-host";
import { machineIndex } from "../crew/machine-index";
import { jobInventory } from "../runtime/claude/job-inventory";
import { mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readReservations } from "../crew/machine-participants";
import { launchCommand } from "../commands/launch";
import { startIndependent, releaseIndependent } from "../crew/independent";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { newRunFile, withLaunched } from "../crew/run-state";
import { ordinaryRoster } from "../sessions/capacity-roster";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { createTree } from "./tree";
import { withLegacyLease } from "../workspaces/coordination";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { crewTick } from "../commands/crew/tick";
import { stubRunner, type CannedRuns } from "./stub-runner";
import { claim } from "./factories";

const NO_ORIGIN = [[["git", "remote", "get-url", "origin"], { code: 2 }]] satisfies CannedRuns;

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

test("two idle Claude tabs with an old execution title leave room, while busy and uncertain work still count", async () => {
  const tree = createTree("idle-interactive-");
  try {
    const root = realpathSync(tree.root);
    const home = join(root, "passive");
    const procStart = "Sat Dec 19 22:00:00 2026";
    const runner = stubRunner([[["ps", "-o"], { stdout: [3131, 4141].map(pid => pid + " " + procStart).join("\n") }]]);
    const tab = (pid: number, status: string, kind?: string) => {
      const session = { pid, sessionId: "tab-" + pid, cwd: root, name: "other execute 13", kind, status, procStart, updatedAt: 1 };
      tree.write("passive/sessions/" + pid + ".json", JSON.stringify(session));
      return session;
    };
    const first = tab(3131, "idle", "interactive");
    const second = tab(4141, "idle", "interactive");
    const active = Array.from({ length: 5 }, (_, i) => agent("w" + i, "working", "old execute " + i));
    const inventory = () => {
      const observed = jobInventory(home, home, runner);
      if (!observed.ok) throw Error(observed.reason);
      return { ok: true as const, value: [...active, ...observed.value] };
    };
    const deps = fastCrewDeps(root, { env, agents: inventory, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
    const store = runFileStore(root, deps.runner, "next");
    if (!store.ok) throw Error(store.reason);
    const text = newRunFile({ runner: "anton", started: "now", overseer: OWN, spec: "next", caps: { workers: 2, babysitters: 1 } });
    store.value.write(text);
    const reserve = (id: string) => admitBackground(store.value, deps, text, { kind: "execute", spec: "next", id });
    const full = { ok: false, reason: expect.stringContaining("machine capacity reached") };
    for (const status of ["busy", "shell", "unexpected"]) {
      tab(3131, status, "interactive");
      expect(await reserve("1")).toMatchObject(full);
    }
    tab(3131, "idle");
    expect(await reserve("1")).toMatchObject(full);
    tab(3131, "idle", "interactive");
    const held = tree.write(".git/spec-board/claims/other#13.json", JSON.stringify(claim({
      spec: "other", phase: "13", sessionId: first.sessionId, workspace: root,
    })));
    expect(await reserve("1")).toMatchObject(full);
    unlinkSync(held);
    const saved = await reserve("1");
    if (!saved.ok) throw Error(saved.reason);
    expect(await reserve("2")).toMatchObject(full);
    expect(await saved.value.cancel()).toMatchObject({ ok: true });
    deps.agents = () => ordinaryRoster(JSON.stringify([...active, first, second]));
    expect((await reserve("1")).ok).toBeTrue();
  } finally { tree.cleanup(); }
});

test("targeted terminal launch reserves before placement and binds the new session", async () => {
  const tree = createTree("ordinary-launch-");
  try {
    const root = realpathSync(tree.root);
    mkdirSync(join(root, ".git"));
    const crew = fastCrewDeps(root, { env, gitAnswers: NO_ORIGIN, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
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
    // Nobody opened that tab: later its phase is free for the next session.
    const later = { ...crew, now: () => new Date(crew.now().getTime() + 11 * 60_000) };
    const before = readFileSync(join(root, ".git/spec-board/crew/reservations.json"), "utf8");
    expect((await startIndependent(root, later, "work", "2", true)).ok).toBeTrue();
    expect(file()).toMatchObject([{ session: { id: OWN } }]);
    writeFileSync(join(root, ".git/spec-board/crew/reservations.json"), before);
    expect(await releaseIndependent(root, worker, "work", ["2"])).toBeTrue();
    expect(file()).toEqual([]);
  } finally { tree.cleanup(); }
});

test("a failed design tab placement can retry after another writer blocked its cleanup", async () => {
  const tree = createTree("independent-retry-");
  const release = Promise.withResolvers<void>();
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    mkdirSync(common);
    const crew = fastCrewDeps(root, { env, gitAnswers: NO_ORIGIN, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
    const args = ["execute", "design", "12"];
    const entered = Promise.withResolvers<void>();
    const placing = Promise.withResolvers<void>();
    const writer = placing.promise.then(() => withLegacyLease(root, crew.runner, async () => {
      entered.resolve();
      await release.promise;
      return { ok: true, value: true };
    }, { scope: "edit:overlapping", permits: () => false }));
    const launch = (busy: boolean) => dispatchLegacy(root, ["launch", ...args], crew.runner, () =>
      launchCommand(root, args, { env, crew, runner: crew.runner, place: async () => {
        if (!busy) return { ok: true, value: { kind: "found", path: root, branch: "feat/design-pr-g" } };
        placing.resolve();
        await Promise.race([entered.promise, writer]);
        return { ok: true, value: { kind: "busy", path: root, branch: "feat/design", holder: "phase 10" } };
      } }), { refusal: "none" });
    const failure = await launch(true);
    release.resolve();
    expect((await writer).ok).toBeTrue();
    expect(readReservations(common)).toMatchObject([{ state: "starting", reservation: { cwd: common } }]);
    const retry = await launch(false);
    expect(retry).toContain("--session-id");
    expect(failure).toContain("phase 10");
    expect(failure).toContain("is still running");
    const session = retry.match(/--session-id ([a-f0-9-]+)/)?.[1];
    const bound = readReservations(common);
    expect(bound).toMatchObject([{ state: "outcome-unknown", session: { id: session } }]);
    expect(await launch(false)).toContain("just started");
    expect(readReservations(common)).toEqual(bound);
  } finally { release.resolve(); tree.cleanup(); }
});

test("named reconciliation releases only its unsent tab and fences the delayed launcher", async () => {
  const tree = createTree("tab-recovery-");
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    const crew = fastCrewDeps(root, { env, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
    const spec = "design";
    tree.write(".git/spec-board/crew/run-design.md", newRunFile({ spec, overseer: OWN, runner: "spec-tests", started: "then",
      caps: { workers: 3, babysitters: 2 } }));
    const start = async (name: string, phase: string) => {
      const result = await startIndependent(root, crew, name, phase, false);
      if (!result.ok || !result.value) throw Error("missing preparation");
      return result.value;
    };
    const other = await start("other", "12");
    const sent = await start(spec, "10");
    expect(await sent.bind(root)).toMatchObject({ ok: true });
    const before = readReservations(common);
    const old = await start(spec, "12");
    const { fake, calls } = tickPorts({}, []);
    const tick = () => crewTick(root, ["--spec", spec, "--no-launch"], crew, fake);
    const claim = tree.write(".git/spec-board/claims/design#12.json", JSON.stringify({
      spec, phase: "12", sessionId: "other", workspace: root, claimedAt: "now",
    }));
    const held = readReservations(common);
    await tick();
    expect(readReservations(common)).toEqual(held);
    unlinkSync(claim);
    expect(await tick()).toContain("Released interrupted preparation: design execute 12");
    expect(readReservations(common)).toEqual(before);
    expect(calls.launched).toBeEmpty();
    const replacement = await start(spec, "12");
    const lane = join(root, "G");
    expect(await old.bind(lane)).toMatchObject({ ok: false });
    expect(await replacement.bind(lane, { id: "replacement", source: { runtime: "claude", key: "claude-code" } })).toMatchObject({ ok: true });
    const bound = readReservations(common);
    await old.cancel();
    await tick();
    expect(readReservations(common)).toEqual(bound);
    expect(calls.launched).toBeEmpty();
    expect(await other.cancel()).toBeTrue();
  } finally { tree.cleanup(); }
});

test("a thrown placement error leaves the independent target available", async () => {
  const tree = createTree("unplaced-tab-");
  try {
    const root = realpathSync(tree.root);
    const common = join(root, ".git");
    mkdirSync(common);
    const crew = fastCrewDeps(root, { env, gitAnswers: NO_ORIGIN, machine: { host: "mac", automatic: true, directory: () => join(root, "machine") } });
    const text = await launchCommand(root, ["execute", "design", "12"], {
      env, crew, runner: crew.runner, place: async () => { throw Error("setup interrupted"); },
    });
    expect(text).toContain("setup interrupted");
    expect(readReservations(common)).toEqual([]);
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
    expect(await saved.value.bind(root)).toMatchObject({ ok: false });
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
    expect(await old.value.bind(job.cwd)).toMatchObject({ ok: true });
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
