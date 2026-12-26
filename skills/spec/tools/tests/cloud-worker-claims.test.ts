import { afterEach, expect, test } from "bun:test";
import { claimStatus, unknownReason, type ClaimContext } from "../claims/rules";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import { giveUpWorker } from "../commands/crew/give-up-worker";
import type { RunResult } from "../core/run";
import { lookIn } from "../crew/last-look";
import { cloudProviders } from "../crew/crew-store";
import { changeWorker } from "../crew/rules/worker-life";
import { OWN } from "./crew-tick-fast";
import { notesOf } from "../crew/run-notes";
import { claimEvidence } from "../crew/claim-evidence";
import type { Worker } from "../crew/rules/crews";
import { showCrew } from "../commands/crew/show-crew";
import { storeCloudTips } from "../sync/cloud-tips";
import { bookkeeping } from "../hub/change";
import { cloudHost } from "../runtime/claude/cloud-host";
import { putClaim } from "./claims-in-hub";
import { forbiddenCloud } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { valueOf } from "./hub-fixture";
import { claim, phaseState } from "./factories";
import { claimDocument, claudeSource } from "./runtime-claim-factories";

// The claim of a worker in Claude's cloud. It is taken on this computer, and nothing here can see whether its session runs.

const CLOUD = "cloud-1a2b3c4d";
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

async function withCloudWorker(row: Partial<Worker> | "no row" = {}) {
  const f = crew = await crewInHub();
  const told: string[] = [], answers: RunResult[] = [];
  f.deps.hosts["claude-cloud"] = cloudHost({ terminal: async () => { throw Error("nobody is started here"); }, async run(argv) {
    told.push(argv.slice(2).join(" | "));
    return answers.shift() ?? { code: 0, stdout: "Sent to cloud session.", stderr: "" };
  } });
  const { id: run, project } = f.runs()[0]!;
  const worker: Worker = { id: "1a2b3c4d-0000-4000-8000-000000000000", project, run, host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, sentAt: 1,
    state: "started", session: CLOUD, cwd: f.lane, branch: "feat/alpha-pr-a", cloud: { branch: "cloud/alpha-1-1a2b3c4d", session: "session_01Claude", base: "c0" } };
  if (row !== "no row") f.add({ workers: [{ ...worker, ...row }] });
  putClaim(f.crews.hub, project, claim({ spec: "alpha", phase: "1", sessionId: CLOUD, workspace: f.lane }));
  if (row !== "no row" && !row.cloud) {
    const { hub } = f.crews;
    const lease = valueOf(bookkeeping.takeLease(hub, "sync", "t", f.now(), 1000))!;
    valueOf(storeCloudTips(hub, project, [{ branch: worker.cloud!.branch, tip: "c0" }], f.now(), lease));
    valueOf(bookkeeping.markRead(hub, project, { main: f.now() }));
  }
  const onPhase = () => f.workers().filter(({ target }) => target === "1");
  return { ...f, told, answers, onPhase, isClaimed: () => f.crews.store.read().claims.some(({ session }) => session === CLOUD), giveUp: () => giveUpWorker(f.root, ["execute", "alpha", "1"], f.crews, f.deps) };
}

test("a cloud worker whose row is gone keeps its phase through every tick, until the user says that it is over", async () => {
  const f = await withCloudWorker("no row");
  const before = f.onPhase();
  for (let looked = 0; looked < 3; looked++) await f.tick();
  expect([f.onPhase(), f.isClaimed()]).toEqual([before, true]);
  expect(f.removed).toEqual([]);
  const released = await f.giveUp();
  expect(released).toContain("phase 1 of alpha is free again");
  expect(released).toContain("provider unknown");
  expect(released).toContain("remote stop unconfirmed");
  expect([f.onPhase().map(({ state }) => state), f.isClaimed()]).toEqual([["ended"], false]);
  await f.tick();
  expect(f.onPhase().at(-1)).toMatchObject({ state: "started", session: "dead0001" });
});

test("a tick brings its work home first, says what is in the way, and is due again soon", async () => {
  const f = await withCloudWorker({ cloud: { branch: "cloud/alpha-1-1a2b3c4d" } });
  expect(await f.tick()).toContain("Waiting: alpha execute 1 · its branch could not be read (nobody knows where it began)");
  expect(f.heard()?.retry).toBeTrue();
});

test("a cloud launch whose process died after the claim gives it back, and the phase starts again", async () => {
  const f = await withCloudWorker({ state: "starting", sentAt: undefined, sender: "text nobody can read", cloud: { branch: "cloud/alpha-1-1a2b3c4d" } });
  expect(await f.tick()).toContain("1 launched");
  expect(f.isClaimed()).toBeFalse();
  expect(f.onPhase()).toMatchObject([{ state: "withdrawn", session: CLOUD }, { state: "started", session: "dead0001" }]);
});

test("it goes by its own id where people name it, and is written to while it works", async () => {
  const f = await withCloudWorker();
  expect(await f.message(CLOUD)).toStartWith(`Sent to ${CLOUD} as message 1.`);
  expect(f.told).toEqual([expect.stringMatching(/^Message 1\n\n(.|\n)*Fix the type error too \| --cloud \| session_01Claude$/)]);
  // Until a commit confirms it, nobody writes a second one.
  expect(await f.message(CLOUD)).toContain("not sent. cloud-1a2b3c4d has not confirmed message 1 yet");
  expect(await f.message("cloud")).toBe("crew message: cloud is no worker of this crew");
});

test("nobody who only has Claude's session list takes its claim for abandoned", () => {
  const held = claim({ spec: "alpha", phase: "1", sessionId: CLOUD, workspace: "/gone" });
  const alpha = { spec: { name: "alpha", dir: "/base/docs/specs/alpha" }, hasProgress: true, phases: [phaseState({ id: "1" })] };
  const context: ClaimContext = { sessions: { ok: true, value: [] }, unlistedMayRun: false, worktrees: new Set(), baseStates: new Map([["alpha", alpha]]) };
  expect([claimStatus(held, context), unknownReason(held, context)]).toEqual(["unknown", "its session runs in the cloud"]);
  expect(claimStatus({ ...held, sessionId: "c0ffee12" }, context)).toBe("gone");
  const onList = (id: string) => heldClaimsFromSnapshot([claimDocument({ ref: { source: claudeSource, id } })], { ...context, snapshot: { sessions: [], coverage: [{ source: claudeSource, state: "complete" }] } })[0]?.status;
  expect([onList(CLOUD), onList("c0ffee12")]).toEqual(["unknown", "gone"]);
});

test("a Claude session asks the crew about it, because its own list says nothing", async () => {
  const f = await withCloudWorker();
  const known = await claimEvidence(f.deps, f.common, [CLOUD, "c0ffee12"].map((sessionId) => ({ spec: "alpha", phase: "1", sessionId, workspace: f.lane })));
  expect([...known].map(([id, { kind }]) => [id, kind])).toEqual([[CLOUD, "unknown"]]);
});

test("without a cloud worker nobody calls the cloud: every fixture of the crew has a host that throws", async () => {
  const f = crew = await crewInHub();
  expect(f.deps.hosts["claude-cloud"]).toBe(forbiddenCloud);
  expect(() => forbiddenCloud.start()).toThrow("nobody asked for it");
});

test("the overseer sees its step, its last push and its link, and it is counted apart from the slots here", async () => {
  const f = await withCloudWorker({ cloud: { branch: "cloud/alpha-1-1a2b3c4d", session: "session_01Claude", base: "c0" } }), { hub, project } = f.crews;
  const { run: git } = f.deps.runner;
  let reads = 0;
  let log = "\x1ec1\x1fStart\x1f\x1fSpec-Session: cse_01Claude";
  f.deps.runner.run = (argv, options) => argv[1] === "cat-file" ? { code: 0, stdout: "", stderr: "" } : argv[1] === "log" && argv.at(-2) === "c0..c1" ? ++reads === 1 ? { code: 0, stdout: log, stderr: "" } : { code: 1, stdout: "", stderr: "history unavailable" } : git(argv, options);
  expect([...cloudProviders(hub.db, project)]).toEqual([["cloud/alpha-1-1a2b3c4d", "claude"]]);
  expect(cloudProviders(hub.db, "elsewhere").size).toBe(0);
  const pushedAt = f.now(), lease = valueOf(bookkeeping.takeLease(hub, "sync", "t", pushedAt, 1000))!;
  valueOf(storeCloudTips(hub, project, [{ branch: "cloud/alpha-1-1a2b3c4d", tip: "c1" }], pushedAt, lease));
  valueOf(bookkeeping.markRead(hub, project, { main: pushedAt }));
  f.later(6);
  const shown = () => showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps);
  const said = await shown();
  expect(said).toContain("\n☁ alpha execute 1 · Claude Code (cloud) · cloud-1a2b3c4d · working · last push seen 6 min ago · https://claude.ai/code/session_01Claude\n");
  expect(said).toContain("0 of 6 slots busy · 1 in the cloud");
  expect(reads).toBe(1);
  const unread = await shown();
  expect(unread).toMatch(/progress unknown.*history unavailable/i);
  expect(unread).not.toMatch(/working|nothing pushed/);
  expect(await f.message(CLOUD)).toContain("history unavailable");
  expect(f.told).toEqual([]);
  reads = 0;
  log += "\x1ec1\x1fAsk\x1fKeep the old template?\nRecommended: yes\n\nSpec-State: parked\x1fSpec-State: parked";
  expect(await shown()).toContain('asks: "Keep the old template? Recommended: yes"');
});

test("a provider can confirm an ended turn without sending a stop or restarting it", async () => {
  const f = await withCloudWorker();
  f.deps.hosts["claude-cloud"].send = async (_, message) => {
    expect(message).toMatchObject({ resume: false, stop: true });
    return { kind: "ended", reason: "owned turn finished" };
  };
  expect(await f.giveUp()).toContain("remote turn ended");
  expect(f.told).toEqual([]);
});

test("no cloud continuation can pass a change of owner, pause, stop or release at issue", async () => {
  const f = await withCloudWorker();
  const { store } = f.crews, row = f.onPhase()[0]!, run = f.runs()[0]!;
  const resume = { resume: true, input: "answer", turns: "", boundary: "c0", number: 1 };
  const change = (worker: Worker, by = OWN) => changeWorker(store.read(), by, worker, { ...worker, message: resume }).ok;
  expect(change(row)).toBeTrue();
  expect(change(row, "other")).toBeFalse();
  expect(change({ ...row, state: "released" })).toBeFalse();
  expect(change({ ...row, cloud: { ...row.cloud!, leaves: { by: f.now(), why: "back" } } })).toBeFalse();
  f.change({ state: "paused" });
  expect(change(row)).toBeFalse();
  expect(changeWorker(store.read(), run.overseer!, row, { ...row, message: { ...resume, resume: false } }).ok).toBeTrue();
});

test("before the first round, the cloud worker has no progress reading", async () => {
  const f = await withCloudWorker({ cloud: { branch: "cloud/alpha-1-1a2b3c4d", base: "c0" } });
  const said = await showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps);
  expect(said).toMatch(/progress unknown.*not asked/i);
  expect(said).not.toContain("nothing pushed");
});

test("without one the overseer reads nothing about the cloud", async () => {
  const f = crew = await crewInHub();
  expect(await showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps)).not.toContain("cloud");
});

test("a message that Claude refused uses up its number, because it may have arrived all the same", async () => {
  const f = await withCloudWorker();
  f.answers.push({ code: 1, stdout: "", stderr: "connection lost" });
  expect(await f.message(CLOUD)).toContain("connection lost");
  await f.message(CLOUD);
  expect(f.told.map((each) => each.split("\n")[0])).toEqual(["Message 1", "Message 2"]);
});

// What the look of a tick remembers, with this commit seen by the last round and that one by carrying.
async function rememberedTip(round: string, carried: string | undefined, row: Partial<Worker>) {
  const f = await withCloudWorker({ cloud: { branch: "cloud/alpha-1-1a2b3c4d", session: "session_01Claude", base: "c0", carried: "c2" }, ...row }), { hub, project } = f.crews;
  const { run: git } = f.deps.runner;
  f.deps.runner.run = (argv, options) => {
    if (argv[1] === "ls-remote" && argv.at(-1)?.startsWith("refs/heads/cloud/")) return { code: carried ? 0 : 128, stdout: carried ? `${carried}\trefs/heads/x` : "", stderr: "no answer" };
    return argv[1] === "cat-file" ? { code: 0, stdout: "", stderr: "" } : argv[1] === "log" && argv.at(-2)?.startsWith("c0..") ? { code: 0, stdout: `\x1e${argv.at(-2)!.slice(4)}\x1fStart\x1f\x1fSpec-Session: cse_01`, stderr: "" } : git(argv, options);
  };
  const lease = valueOf(bookkeeping.takeLease(hub, "sync", "t", f.now(), 1000))!;
  valueOf(storeCloudTips(hub, project, [{ branch: "cloud/alpha-1-1a2b3c4d", tip: round }], f.now(), lease));
  valueOf(bookkeeping.markRead(hub, project, { main: f.now() }));
  await f.tick("--no-launch");
  return lookIn(valueOf(notesOf(hub, f.runs()[0]!.id)).seen)?.tips.get("1a2b3c4d-0000-4000-8000-000000000000");
}

test("a look remembers the commit it carried, unless an open message can only be settled once a round saw that commit", async () => {
  const message = { resume: false, turns: "", boundary: "", input: "d", number: 1 };
  expect(await rememberedTip("c1", "c2", {})).toBe("c2");
  expect(await rememberedTip("c1", "c2", { message })).toBeUndefined();
  expect(await rememberedTip("c2", "c2", { message })).toBe("c2");
});

test("a branch that could not be read is tried again later, and wakes nobody after every round", async () => {
  expect(await rememberedTip("c1", undefined, {})).toBe("c1");
});
