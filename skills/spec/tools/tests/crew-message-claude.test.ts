import { afterEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { claimFile, type Claim } from "../claims/store";
import { claimRef } from "../claims/remote-payload";
import { crewMessage } from "../commands/crew/message";
import { gitAt } from "../core/git";
import { admitBackground } from "../crew/background-admission";
import { bindClaim } from "../crew/claim-recovery";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { reservationOf } from "../crew/reservations-document";
import { withLaunched } from "../crew/run-state";
import { observedMessage } from "../crew/worker-followup";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { agent, crewTree, env, OWN } from "./crew-tick-fast";
import { fastCrewDeps, type Agent } from "./crew-fake-deps";
import { unwrap } from "./crew-tick-fixture";
import { liveSession } from "./factories";

const HEAD = "a".repeat(40), CLAIM = "c".repeat(40);
const ID = "dead0001", SESSION = ID + "-1234-4567-8912-123456789abc";
const TEXT = "Your crew overseer sent this message within the existing assignment and approvals.\nFix the type error too";

const clean: (() => void)[] = [];
afterEach(() => { for (const cleanup of clean.splice(0)) cleanup(); });

// A Claude worker that claimed phase 1 of alpha in its own folder. `state` says what Claude lists for it.
async function claudeWorker() {
  const tree = crewTree();
  clean.push(tree.cleanup);
  const root = realpathSync(tree.root);
  const cwd = join(root, "lane"), common = join(root, ".git"), home = join(root, "home");
  mkdirSync(cwd);
  mkdirSync(home);
  mkdirSync(join(common, "spec-board/crew/briefs"), { recursive: true });
  const ref = claimRef("alpha", "1"), url = "https://git.example/alpha.git\n";
  const git: Record<string, string> = { "remote": "origin\n", "remote get-url": url, "rev-parse HEAD": HEAD, "branch --show-current": "feat/alpha",
    "merge-base --is-ancestor": "", "ls-remote --refs": CLAIM + "\t" + ref };
  const deps = fastCrewDeps(root, { env, claudeHome: home, sessions: [liveSession({ sessionId: OWN, cwd: root })],
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") } });
  const { run } = deps.runner;
  const sent: string[][] = [];
  let reply = { code: 0, stdout: "backgrounded · " + ID + " · alpha", stderr: "" };
  deps.runner.run = (argv, options) => {
    const [command, ...words] = argv;
    if (command === "ps") return { code: 0, stderr: "", stdout: process.pid + " 100 1 Fri Dec 18 20:30:01 2026" };
    if (command === "claude") return sent.push([...argv]) && words[0] === "--bg" ? reply : { code: 0, stdout: "", stderr: "" };
    const known = git[words.slice(0, 2).join(" ")];
    if (words[0] === "config") return { code: 1, stdout: "", stderr: "" };
    if (options?.cwd === cwd && words.includes("--show-toplevel")) return { code: 0, stdout: cwd + "\n" + common + "\n", stderr: "" };
    return known === undefined ? run(argv, options) : { code: 0, stdout: known, stderr: "" };
  };
  const job: Agent = { ...agent(ID, "working", "alpha execute 1"), sessionId: SESSION, cwd };
  const jobs = [job];
  deps.agents = () => ({ ok: true, value: jobs });
  tree.run({ spec: "alpha", workers: 2 });
  const store = unwrap(runFileStore(root, deps.runner, "alpha"));
  store.write(store.read()!.replace("runner: anton-haskevych", "runner: spec-tests"));
  const saved = unwrap(await admitBackground(store, deps, store.read()!, { kind: "execute", spec: "alpha", id: "1" }));
  await saved.bind(cwd, { branch: "feat/alpha", head: HEAD, hold: false });
  expect(await saved.receipt(ID)).toBeTrue();
  store.write(withLaunched(store.read()!, [{ id: ID, title: "alpha execute 1", at: "2026-10-01T00:00:00Z" }]));
  const reservation = () => reservationOf(readReservations(common)![0]!);
  const claim: Claim = { spec: "alpha", phase: "1", sessionId: SESSION, workspace: cwd, branch: "feat/alpha", claimedAt: "2026-10-01T00:00:00Z" };
  const file = claimFile(join(common, "spec-board/claims"), "alpha", "1");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(claim));
  bindClaim(gitAt(cwd, deps.runner), reservation())!(claim, CLAIM);

  const tell = (...flags: string[]) => dispatchLegacy(root, ["crew", "message"], deps.runner,
    () => crewMessage({ ok: true, value: store }, [ID, "Fix the type error too", ...flags], deps, { root: "/plugin", revision: "r" }), { refusal: "none" });
  return { root, file, sent, tell, job, jobs, message: () => observedMessage(reservation()),
    answer: (stdout: string, code = 0) => { reply = { code, stdout, stderr: code ? "timed out after 60000 ms" : "" }; } };
}

test("a Claude worker that still has its session is told by SendMessage, and nothing is sent to it", async () => {
  const w = await claudeWorker();
  for (const state of ["working", "blocked"] as const) {
    w.job.state = state;
    expect(await w.tell("--resume")).toContain('SendMessage "alpha execute 1"');
  }
  expect(w.sent).toEqual([]);
  expect(w.message()).toBeUndefined();
});

test("an ended Claude worker is woken once by its full id, without a flag, and can be told again later", async () => {
  const w = await claudeWorker();
  w.job.state = "done";
  await expect(w.tell()).rejects.toThrow("--resume");
  expect(await w.tell("--resume")).toContain(ID + " has the message");
  expect(w.sent).toEqual([["claude", "--bg", "--resume", SESSION, TEXT]]);
  expect(w.message()).toStartWith("observed ");
  expect(await w.tell("--resume")).toContain("has the message");
});

test("a copy that was removed leaves no trace, a lost reply keeps the worker until somebody looked", async () => {
  const w = await claudeWorker();
  w.job.state = "done";
  w.answer("backgrounded · b7654321 · alpha");
  await expect(w.tell("--resume")).rejects.toThrow("copy");
  expect(w.message()).toBeUndefined();
  w.answer("", 143);
  await expect(w.tell("--resume")).rejects.toThrow("unconfirmed");
  expect(w.message()).toBeNull();
  await expect(w.tell("--resume")).rejects.toThrow("Do not resend");
  expect(w.sent.filter(argv => argv[1] === "--bg")).toHaveLength(2);
});

test("an ended Claude worker is not woken without its claim, its folder or a free slot", async () => {
  const w = await claudeWorker();
  w.job.state = "done";
  const claim = readFileSync(w.file, "utf8");
  writeFileSync(w.file, claim.replace(SESSION, "somebody-else"));
  await expect(w.tell("--resume")).rejects.toThrow("claim");
  writeFileSync(w.file, claim.replace("/lane", "/elsewhere"));
  await expect(w.tell("--resume")).rejects.toThrow("original worker claim and checkout");
  writeFileSync(w.file, claim);
  w.jobs.push(...Array.from({ length: 6 }, (_, i) => agent("beef000" + i, "working", "elsewhere execute " + (i + 1))));
  await expect(w.tell("--resume")).rejects.toThrow("capacity");
  expect(w.sent).toEqual([]);
  expect(w.message()).toBeUndefined();
});
