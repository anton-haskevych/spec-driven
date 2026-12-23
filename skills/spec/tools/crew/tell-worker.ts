import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { prClaimId } from "../claims/pr-claim";
import { claimFile, claimFromRecord } from "../claims/store";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { readPlansAt } from "../plan/read-plans";
import { livenessOf } from "../runtime/liveness";
import { LOCAL_CODEX } from "../runtime/sessions";
import { ownSessionId } from "../sessions/own";
import { ownsExecutionClaim, ownsPrClaim } from "./claim-recovery";
import { withControl } from "./controller";
import type { CrewDeps, RunFileStore } from "./deps";
import { knownWorker } from "./known-worker";
import { readReleased } from "./launch-released";
import { readReservations } from "./machine-participants";
import { reserveMessage } from "./message-receipt";
import { startupReceipt } from "./pickup-evidence";
import { closedLaunch } from "./released-refusal";
import { receiptId, reservationOf } from "./reservations-document";
import { prepareResume } from "./resume-admission";
import { pauseIdentity, pendingPause } from "./run-authority";
import { controllerToken, parseRunFile } from "./run-state";
import { observedMessage } from "./worker-followup";
import { sameWorker, type OwnedWorker, type WorkerHandle } from "./worker-ownership";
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
  return [
    "Resume your existing PR assignment and claim in the same checkout. Preserve all local work and the original CI timeline.",
    "Use the controller's installed plugin for this continuation. Keep your original assignment and shipping mode.",
    "Read " + plugin.root + "/skills/spec/native-entry.md and babysit.md. Use this command prefix for each operation.",
    babysitterPrefix(r, plugin),
    ...(r.checkout?.hold ? ["Hold for review remains mandatory. Never merge this PR."] : []),
  ].join("\n");
}

const STARTUP = "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.";

// By id, because the row that names the worker is gone once its launch is closed.
function refuseClosedWorker(repository: string, id: string) {
  const released = readReleased(realpathSync.native(repository), { source: LOCAL_CODEX, id: id.replace(/^codex-/, "") });
  if (!released.length) return;
  const fact = released.find(launch => launch.fact)?.fact;
  throw Error("Refused: " + (fact ? closedLaunch(fact) : "this worker's launch was closed.") + " Start a new worker instead.");
}

// The run and the worker as they are now. Anything that changed since the command began stops the message.
function assignedWorker(deps: CrewDeps, { store, id }: Telling, decision: string): OwnedWorker {
  const saved = store.read();
  const run = saved && parseRunFile(saved);
  if (!run || run.overseer !== ownSessionId(deps.env) || run.state !== "running" || pauseIdentity(saved) !== decision || pendingPause(store, saved))
    throw Error("Check the current overseer and run before messaging");
  const repository = dirname(dirname(dirname(store.path)));
  const row = run.launched.some(entry => entry.id === id) && readReservations(repository)?.find(worker => receiptId(worker) === id
    && store.path === join(repository, "spec-board", "crew", reservationOf(worker).run));
  if (!row || row.state !== "owned") throw Error("No matching Codex worker in this run");
  return row;
}

// The same checks before the message and again right before it goes out.
function deliveryCheck(deps: CrewDeps, telling: Telling, row: OwnedWorker, startup: string | undefined, current: () => OwnedWorker) {
  const { id, resume } = telling;
  const { handle } = row;
  const r = handle.reservation;
  const sitter = r.target.kind === "babysit";
  const git = gitAt(r.cwd, deps.runner);
  const claim = claimFile(stateDirIn(r.repository, "claims"), r.target.spec, sitter ? prClaimId(r.target.id) : r.target.id);
  const prior = readIfPresent(claim);
  const startupHead = startup ? git.out(["rev-parse", "HEAD"]) : undefined;
  if (startupHead && !startupHead.ok) throw Error("Cannot verify the stopped worker and checkout");
  return () => {
    if (resume) refuseClosedWorker(r.repository, id);
    if (prior !== readIfPresent(claim) || (prior && claimFromRecord(parseJson(prior))?.sessionId !== id))
      throw Error("Worker claim changed before delivery");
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
  const row = current();
  const r = row.handle.reservation;
  const sitter = r.target.kind === "babysit";
  const startup = resume && !sitter ? startupReceipt(r) : undefined;
  if (startup) {
    const [reading] = await deps.hosts.codex.list([knownWorker(row.handle)]);
    if (!reading || livenessOf(reading.facts).kind !== "ended") throw Error("Cannot verify the stopped worker and checkout");
  }
  const message = startup ? STARTUP + "\n" + text : resume && sitter ? babysitterContinuation(r, plugin) + "\n" + text : text;
  return deliverMessage(deps, { store, handle: row.handle, controller: controllerToken(initial), check: deliveryCheck(deps, telling, row, startup, current),
    message: { text: message, resume, ...(resume && sitter && { skill: join(plugin.root, "skills/spec/SKILL.md") }) } });
}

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
  if (!r.checkout || (r.target.kind === "execute" && !r.checkout.bootstrap)) throw Error("Missing original execution binding");
  check();
  const spendsSlot = message.resume && r.target.kind === "execute";
  if (spendsSlot && !deps.machine?.automatic) throw Error("Cannot verify machine capacity");
  const admit = spendsSlot ? await prepareResume({ directory: deps.machine!.directory(r.repository), deps, store }, handle, controller) : undefined;
  let record: ReturnType<typeof reserveMessage> | undefined;
  const known = knownWorker(handle);
  const outcome = await deps.hosts[handle.session.source.runtime].send(known, message, (attempt, issue) =>
    withControl<string | undefined>(store, store.read(), "Crew controller busy", () => {
      check();
      record = reserveMessage({ handle, controller, runner: deps.runner, previous, check, admit }, attempt);
      issue();
      record({ submitted: true });
      return undefined;
    }));
  if (outcome.kind === "not-delivered") throw Error(outcome.reason);
  if (outcome.kind === "uncertain") throw Error("Delivery unconfirmed. Check the same thread on the next crew observation. Do not resend. " + outcome.reason);
  record?.({ accepted: outcome.turn });
  return "Accepted by " + known.id + " · " + (message.resume ? "resumed" : "steered") + " turn " + outcome.turn;
}
