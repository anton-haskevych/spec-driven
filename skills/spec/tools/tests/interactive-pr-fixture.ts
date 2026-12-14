import { join } from "node:path";
import { readOriginClaims } from "../claims/origin-claims";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveMergeApproval } from "../launch/interactive-merge";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import type { PrivatePrPorts } from "../launch/private-pr";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runHeldController } from "../runtime/codex/held-controller";
import { runInteractiveController } from "../runtime/codex/interactive-controller";
import { sessionKey } from "../runtime/identity";
import { heldResponse, origin, page, thread } from "./held-pr-fixture";
import { interactivePortFixture } from "./interactive-port-fixture";
import { receiverTransport } from "./interactive-receiver-cases";
import { managedTreeDeps } from "./managed-tree-fixture";
import { check, prView } from "./pr-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { terminalProofFixture } from "./terminal-proof-fixture";

interface Repo { root: string; project: string; path: string; branch: string; head: string; base: string }
const name = "alpha babysit A";
const mergeCommit = "e".repeat(40);

function recordings(repo: Repo, git: Runner, approved: boolean) {
  const { head, base } = repo;
  const body = heldResponse({ headRefOid: head, baseRefOid: base, review: approved ? "approved" : "none" });
  const pr = body.data.repository.pullRequest;
  const last = pr.commits.nodes[0]!.commit;
  const rows = last.statusCheckRollup.contexts.nodes;
  last.statusCheckRollup.contexts = page([...rows, { ...rows[0]!, name: "External", conclusion: "FAILURE" }]);
  const calls: string[] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git" || argv.includes("push") || !options?.cwd?.startsWith(repo.root + "/")) throw Error("unexpected command");
    if (argv.includes("get-url")) return { code: 0, stdout: origin + "\n", stderr: "" };
    return git.run(argv, { ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: "file" } });
  } };
  const asyncRunner: PrivatePrPorts["board"]["asyncRunner"] = { async run(argv, options) {
    if (argv[0] === "git") return runner.run(argv, options);
    calls.push(argv.slice(0, 3).join(" "));
    if (argv[0] !== "gh" || !["pr", "api"].includes(argv[1]!)) throw Error("unexpected external call");
    const list = { ...pr, labels: [], statusCheckRollup: last.statusCheckRollup.contexts.nodes };
    const data = argv[1] === "api" ? body : argv.includes("open") ? [list] : [];
    return { code: 0, stdout: JSON.stringify(data), stderr: "" };
  } };
  return { runner, asyncRunner, last, pr, calls };
}

function simulatedMerge(repo: Repo) {
  const attempts: InteractiveMergeApproval[] = [];
  const state = { grant: undefined as InteractiveMergeApproval | undefined, lost: false, deployed: mergeCommit };
  const port: PrivatePrPorts["merge"] = {
    approval: () => state.grant,
    async merge(request) {
      attempts.push(request);
      if (state.lost) throw Error("lost reply");
      return mergeCommit;
    },
    async close() {
      const { target, delivery } = state.grant!;
      return {
        pr: { ...prView({ state: "MERGED", mergeCommit, headRefName: repo.branch, headRefOid: repo.head, checks: [check()] }),
          origin, baseRefOid: mergeCommit, crossRepository: false, labels: [], deployment: "clear", checksHead: repo.head,
          review: "approved", reviewedHead: repo.head, reviewThreads: { total: 0, unresolved: 0, outdatedUnresolved: 0 }, external: ["External"] },
        method: "squash", receipt: { delivery, target, mergeCommit, claimReleased: true, safeToClose: true },
        deployment: { gate: "release", status: "live", mergeCommit: state.deployed },
      };
    },
  };
  return { attempts, state, port };
}

export function interactivePrFixture(repo: Repo, git: Runner, approved = false, hold = false) {
  const { project, root, path, base, branch, head } = repo;
  const records = recordings(repo, git, approved);
  const { runner, asyncRunner } = records;
  const codex = interactivePortFixture(path);
  codex.replies.set("thread/read", { thread: { ...codex.thread, name } });
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok) throw Error(assets.reason);
  const installation = { source: LOCAL_CODEX, candidate: assets.value };
  const own = { source: LOCAL_CODEX, id: "owner" };
  const sessions = [runtimeSession(own, { status: "busy", cwd: project })];
  const idle = runtimeSession({ source: LOCAL_CODEX, id: "fresh" }, { status: "idle", cwd: path, name });
  const snapshot = { sessions, coverage: [{ source: LOCAL_CODEX, state: "complete" as const }] };
  const workspace = { ...managedTreeDeps(project, root, runner), own, sources: [LOCAL_CODEX], async refreshSessions() {
    const startDirs = new Map(sessions.map(row => [sessionKey(row.ref), row.cwd]));
    return { ok: true, value: { snapshot, startDirs } } as const;
  } };
  const command = ["launch", "babysit", "alpha", "A", ...(hold ? ["hold"] : [])];
  const capture = { request: command.join(" "), binding: "sender", question: "", answer: "" };
  const terminal = stubRunner([]);
  const merge = simulatedMerge(repo);
  const ports: PrivatePrPorts = {
    cwd: project, workspace, installation, capture: () => capture, merge: merge.port,
    hosts: { codex, claude: { source: { runtime: "claude", key: "unused" }, runner: terminal, env: {} } },
    board: { asyncRunner, readers: [{ source: LOCAL_CODEX, read: async () => snapshot }],
      remote: { holder: { host: "fixture", user: "spec-tests" }, legacySource: () => undefined, read: readOriginClaims(runner) } },
  };
  return actions({ repo, records, ports, capture, codex, sessions, idle, terminal, merge, command });
}

type Setup = {
  repo: Repo; records: ReturnType<typeof recordings>; ports: PrivatePrPorts; capture: ReturnType<PrivatePrPorts["capture"]>;
  codex: ReturnType<typeof interactivePortFixture>; sessions: ReturnType<typeof runtimeSession>[];
  idle: ReturnType<typeof runtimeSession>; terminal: ReturnType<typeof stubRunner>; merge: ReturnType<typeof simulatedMerge>; command: string[];
};

function actions(setup: Setup) {
  const { repo, ports, command, codex, sessions, idle, capture, merge, records } = setup;
  const { project, path, branch, head, base } = repo;
  function run(stage = "") {
    const argv = [...(stage ? [stage] : []), ...command];
    if (stage === "receive") return runInteractiveController([stage], undefined, undefined, ports);
    if (command.includes("hold")) return runHeldController(argv, undefined, ports);
    return runInteractiveController(argv, undefined, undefined, ports);
  }
  const turns = () => codex.calls.filter(call => call.method === "turn/start");
  const reservations = () => pendingInteractiveLaunches(join(project, ".git/spec-board"));
  codex.events.after = method => { if (method === "thread/read") sessions.push(idle); };
  async function reply() {
    const question = await run();
    if (!question.ok || question.value.kind !== "question") throw Error(JSON.stringify(question));
    capture.question = question.value.finalAnswer;
    capture.answer = "Yes, launch";
    return run("reply");
  }
  function prepareReceiver() {
    const list = reservations();
    if (!list.ok || list.value.length !== 1) throw Error("expected one reservation");
    const { id, target } = list.value[0]!;
    if (target.mode !== "babysit") throw Error("not a PR");
    const proof = terminalProofFixture(target, turns()[0]!.params, codex.endpoint);
    proof.thread.name = name;
    idle.status = "busy";
    const { native } = receiverTransport(codex, proof, { path, branch, head, base: { branch: "main", head: base, url: origin } });
    ports.receiver = { ...native, cwd: path };
    merge.state.grant = { target, delivery: { id, root: proof.delivery.root }, base: { branch: "main", head: base, url: origin },
      external: ["External"], method: "squash", deployGate: "release" };
    return proof;
  }
  const unresolved = () => { records.pr.reviewThreads = page([thread("new", false)]); };
  function status(proof: ReturnType<typeof terminalProofFixture>) {
    const thread = { ...proof.thread, turns: [
      { ...proof.turn, status: "completed", items: [proof.message.item] }, { id: "watch", status: "inProgress" },
    ] };
    return runHeldController(["status"], undefined, {
      ...ports, cwd: path, workspace: { ...ports.workspace, own: idle.ref },
      capture: () => ({ request: "babysit alpha A hold", thread, binding: "receiver" }),
    });
  }
  return { ...setup, run, reply, turns, reservations, prepareReceiver, unresolved, status };
}
