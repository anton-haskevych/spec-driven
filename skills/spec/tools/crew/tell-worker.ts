import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { prClaimId } from "../claims/pr-claim";
import { claimFile, claimFromRecord } from "../claims/store";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { readPlansAt } from "../plan/read-plans";
import { describeLiveness, livenessOf } from "../runtime/liveness";
import { ownSessionId, sessionRefOf } from "../sessions/own";
import { ownsExecutionClaim, ownsPrClaim } from "./claim-recovery";
import { claimedBy } from "./claim-state";
import { withControl } from "./controller";
import type { CrewDeps, RunFileStore } from "./deps";
import { knownWorker } from "./known-worker";
import { workersOf } from "./read-workers";
import { isSession } from "./rules/crews";
import { readReservations } from "./machine-participants";
import { reserveMessage } from "./message-receipt";
import { startupReceipt } from "./pickup-evidence";
import { workerLiveness } from "./release-worker";
import { describeClosed } from "./released-refusal";
import { handleOf, receiptId, reservationOf, workerTitle, type ReservedWorker } from "./reservations-document";
import { prepareResume } from "./resume-admission";
import { pauseIdentity, pendingPause } from "./run-authority";
import { controllerToken, parseRunFile } from "./run-state";
import { observedMessage } from "./worker-followup";
import { sameWorker, type WorkerHandle } from "./worker-ownership";
import { checkoutProblem, startupResumeProblem } from "./worker-progress";

export interface Telling {
  store: RunFileStore;
  id: string;
  text: string;
  resume: boolean;
  // The plugin a resumed babysitter goes on with.
  plugin: { root: string; revision: string };
  // The run's authority when the command began.
  expected?: string;
}

export function babysitterPrefix({ target, checkout }: WorkerHandle["reservation"], { root, revision }: Telling["plugin"]) {
  const request = ["babysit", target.spec, target.id, ...(checkout?.hold ? ["hold"] : [])].join(" ");
  return 'bun "' + root + '/skills/spec/tools/codex.ts" spec "' + request + '" ' + revision + " --";
}

function babysitterContinuation(r: WorkerHandle["reservation"], plugin: Telling["plugin"]) {
  // A woken Claude session keeps its own skill and commands.
  const command = r.source.runtime === "claude" ? [] : [
    "Use the controller's installed plugin for this continuation. Keep your original assignment and shipping mode.",
    "Read " + plugin.root + "/skills/spec/native-entry.md and babysit.md. Use this command prefix for each operation.",
    babysitterPrefix(r, plugin),
  ];
  return [
    "Resume your existing PR assignment and claim in the same checkout. Preserve all local work and the original CI timeline.",
    ...command,
    ...(r.checkout?.hold ? ["Hold for review remains mandatory. Never merge this PR."] : []),
  ].join("\n");
}

const STARTUP = "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.";

// By id, because the row that names the worker is gone once its launch is closed.
function refuseClosedWorker(repository: string, id: string) {
  const workers = workersOf(realpathSync.native(repository));
  const closed = workers.ok ? workers.value.findLast((worker) => worker.state === "ended" && isSession(worker, id)) : undefined;
  if (closed) throw Error("Refused: " + describeClosed(closed) + " Start a new worker instead.");
}

interface Told {
  row: ReservedWorker;
  handle: WorkerHandle;
  // When its launch row was written.
  at?: string;
}

// The run and the worker as they are now. Anything that changed since the command began stops the message.
function assignedWorker(deps: CrewDeps, { store, id }: Telling, decision: string): Told {
  const saved = store.read();
  const run = saved && parseRunFile(saved);
  if (!run || run.overseer !== ownSessionId(deps.env) || run.state !== "running" || pauseIdentity(saved) !== decision || pendingPause(store, saved))
    throw Error("Check the current overseer and run before messaging");
  const repository = dirname(dirname(dirname(store.path)));
  const entry = run.launched.find(launch => launch.id === id);
  const row = entry && readReservations(repository)?.find(worker => receiptId(worker) === id
    && store.path === join(repository, "spec-board", "crew", reservationOf(worker).run));
  const handle = row && handleOf(row);
  if (!handle) throw Error("No matching worker in this run");
  return { row, handle, at: entry?.at };
}

const stillEnded = (deps: CrewDeps, { row, at }: Told) => workerLiveness(deps, { worker: row, at, codex: [] });

// Claude wakes a session only once its process is gone. Until then only the overseer's own SendMessage reaches it.
function toldByHand(deps: CrewDeps, told: Told, { id, resume }: Telling): string | undefined {
  const liveness = stillEnded(deps, told);
  if (liveness.kind === "unknown") throw Error("The worker " + describeLiveness(liveness) + ". Check it again on the next tick");
  if (liveness.kind === "running" || deps.hosts.claude.listNow!().of(id).turnEnded)
    return `Not sent. ${id} still has its session → SendMessage "${workerTitle(told.handle.reservation.target)}"`;
  if (!resume) throw Error("The worker has ended. Add --resume to wake it");
}

// The same checks before the message and again right before it goes out.
function deliveryCheck(deps: CrewDeps, telling: Telling, told: Told, startup: string | undefined, current: () => Told) {
  const { id, resume } = telling;
  const { row, handle } = told;
  const r = handle.reservation;
  const sitter = r.target.kind === "babysit";
  const git = gitAt(r.cwd, deps.runner);
  const claim = claimFile(stateDirIn(r.repository, "claims"), r.target.spec, sitter ? prClaimId(r.target.id) : r.target.id);
  const prior = readIfPresent(claim);
  const startupHead = startup ? git.out(["rev-parse", "HEAD"]) : undefined;
  if (startupHead && !startupHead.ok) throw Error("Cannot verify the stopped worker and checkout");
  return () => {
    if (resume) refuseClosedWorker(r.repository, id);
    const holder = prior ? claimFromRecord(parseJson(prior)) : undefined;
    if (prior !== readIfPresent(claim) || (prior && !(holder && claimedBy(row, holder)))) throw Error("Worker claim changed before delivery");
    if (r.source.runtime === "claude" && stillEnded(deps, told).kind !== "ended") throw Error("The worker woke up before delivery");
    if (resume && !sitter && !startup) {
      const head = git.out(["rev-parse", "HEAD"]);
      if (!head.ok || checkoutProblem(git, r, false) || !ownsExecutionClaim(git, row, head.value))
        throw Error("Cannot resume without the original worker claim and checkout");
    }
    if (resume && sitter && !ownsPrClaim(git, handle)) throw Error("Cannot resume without the original PR claim and checkout");
    if (startup && startupHead) {
      const problem = startupResumeProblem(git, r, readPlansAt(r.cwd, deps, deps.now()), startupHead.value);
      if (problem) throw Error("Startup resume held · " + problem);
      if (startupReceipt(r) !== startup) throw Error("Startup ownership changed");
      const sessions = deps.liveSessions();
      if (readReservations(r.repository)?.filter(w => reservationOf(w).cwd === r.cwd).length !== 1
        || !sessions.ok || sessions.value.some(s => s.cwd === r.cwd && s.sessionId !== id && s.status !== "idle"))
        throw Error("Another worker may be using the startup checkout");
    }
    if (!sameWorker(current().handle, handle)) throw Error("Worker assignment changed before delivery");
  };
}

export async function tellWorker(deps: CrewDeps, telling: Telling): Promise<string> {
  const { store, id, text, resume, plugin, expected } = telling;
  if (resume) refuseClosedWorker(dirname(dirname(dirname(store.path))), id);
  const initial = store.read() ?? "";
  const decision = pauseIdentity(initial);
  if (expected && expected !== decision) throw Error("Crew controller changed before delivery");
  const current = () => assignedWorker(deps, telling, decision);
  const told = current();
  const r = told.handle.reservation;
  const byHand = r.source.runtime === "claude" ? toldByHand(deps, told, telling) : undefined;
  if (byHand) return byHand;
  const sitter = r.target.kind === "babysit";
  const startup = resume && !sitter ? startupReceipt(r) : undefined;
  if (startup) {
    const [reading] = await deps.hosts.codex.list([knownWorker(told.handle)]);
    if (!reading || livenessOf(reading.facts).kind !== "ended") throw Error("Cannot verify the stopped worker and checkout");
  }
  const message = startup ? STARTUP + "\n" + text : resume && sitter ? babysitterContinuation(r, plugin) + "\n" + text : text;
  return deliverMessage(deps, { store, handle: told.handle, controller: controllerToken(initial), check: deliveryCheck(deps, telling, told, startup, current),
    message: { text: message, resume, ...(resume && sitter && { skill: join(plugin.root, "skills/spec/SKILL.md") }) } });
}

const FROM_OVERSEER = "Your crew overseer sent this message within the existing assignment and approvals.\n";

interface Delivery {
  store: RunFileStore;
  handle: WorkerHandle;
  controller: string;
  message: { text: string; resume: boolean; skill?: string };
  check(): void;
}

// A resumed worker takes its slot again before anything is sent, because it stopped counting when its turn ended.
export async function deliverMessage(deps: CrewDeps, { store, handle, controller, message, check }: Delivery): Promise<string> {
  const r = handle.reservation;
  const previous = observedMessage(r);
  if (previous === null) throw Error("Delivery unconfirmed. Wait for a crew observation. Do not resend.");
  // Only Codex has the first message bound to its launch.
  if (!r.checkout || (r.target.kind === "execute" && r.source.runtime === "codex" && !r.checkout.bootstrap)) throw Error("Missing original execution binding");
  check();
  const spendsSlot = message.resume && r.target.kind === "execute";
  if (spendsSlot && !deps.machine?.automatic) throw Error("Cannot verify machine capacity");
  const admit = spendsSlot ? await prepareResume({ directory: deps.machine!.directory(r.repository), deps, store }, handle, controller) : undefined;
  let receipt: ReturnType<typeof reserveMessage> | undefined;
  const known = knownWorker(handle);
  const outcome = await deps.hosts[handle.session.source.runtime].send(known, { ...message, text: FROM_OVERSEER + message.text }, (attempt, issue) =>
    withControl<string | undefined>(store, store.read(), "Crew controller busy", () => {
      check();
      receipt = reserveMessage({ handle, controller, runner: deps.runner, previous, check, admit }, attempt);
      issue();
      receipt.note({ submitted: true });
      return undefined;
    }));
  if (outcome.kind === "not-delivered") {
    receipt?.withdraw();
    throw Error(outcome.reason);
  }
  if (outcome.kind === "uncertain") throw Error("Delivery unconfirmed. Check the same worker on the next crew observation. Do not resend. " + outcome.reason);
  if (!outcome.turn) {
    receipt?.delivered();
    return known.id + " has the message and works again";
  }
  receipt?.note({ accepted: outcome.turn });
  return "Accepted by " + known.id + " · " + (message.resume ? "resumed" : "steered") + " turn " + outcome.turn;
}
