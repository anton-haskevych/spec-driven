import { startOf } from "../worker-identity";
import type { Action, Answer, Gate } from "../../core/run-action";
import type { Result } from "../../core/result";
import type { StartRequest, WorkerHost } from "../../runtime/worker-host";
import type { Worker } from "../rules/crews";
import { afterStart, afterTabOpened, arrived, interrupted, withdrawn } from "../rules/worker-life";
import { settleStart, startSession } from "./start-session";

export type Place = Required<Pick<Worker, "cwd">> & Pick<Worker, "branch" | "launch" | "claimedAt" | "cloud">;

export type PlacementResult = Result<Place> | { ok: false; reason: string; interrupted: Place };

export interface LaunchPorts {
  // The process that runs this. It is the sender of what it starts.
  me: string;
  reconcile?(worker: Worker): Result<void>;
  // The app it runs in, as the person it was started for has it.
  hostOf(worker: Worker): Pick<WorkerHost, "start" | "find">;
  // Finds the folder or makes it. A second time gives the same one.
  place(worker: Worker): Promise<PlacementResult>;
  // What the person said that counts for it, as ids and as text.
  instructionsFor(worker: Worker): Result<{ ids: readonly string[]; lines: readonly string[] }>;
  request(worker: Worker, instructions: readonly string[]): Promise<Result<StartRequest>>;
  // Whether that process and everything it started are gone.
  isGone(sender: string): boolean;
  now(): number;
}

const wait = (reason: string) => ({ kind: "wait", reason } as const);
const next = (row: Worker) => ({ kind: "next", row } as const);

// Folder, then start, then what came of it. Only the process that took the slot has what the worker is told, so another one
// waits for it, or gives the slot back once it is gone.
export function launch(ports: LaunchPorts): Action<Worker> {
  const settle = settleLaunch(ports);
  return worker => {
    if (worker.state !== "starting" || worker.run === undefined || worker.sender !== ports.me) return settle(worker);
    return (gate) => worker.cwd === undefined ? place(ports, worker, gate) : start(ports, worker, gate);
  };
}

export type RecoveryPorts = Pick<LaunchPorts, "isGone" | "now"> & {
  hostOf(worker: Worker): Pick<WorkerHost, "find">;
};

export function settleLaunch(ports: RecoveryPorts): Action<Worker> {
  return (worker) => {
    if (worker.state === "uncertain") return () => lookUp(ports, worker);
    if (worker.state !== "starting") return undefined;
    if (worker.run === undefined) return async () => {
      const after = afterTabOpened(worker, ports.now());
      return after ? next(after) : wait("its tab was opened a moment ago");
    };
    return async () => takeOverLaunch(ports, worker);
  };
}

function takeOverLaunch({ isGone, now }: RecoveryPorts, worker: Worker): Answer<Worker> {
  if (worker.sender !== undefined && !isGone(worker.sender)) return wait("the process that starts it is still at work");
  return next(interrupted(worker, "sender", "the process that started it stopped before anything was sent", now()));
}

// Nothing was sent yet, so whatever goes wrong here gives the place back.
const prepared = <T extends Result<unknown>>(work: () => Promise<T>) => work().catch((error: unknown) => ({ ok: false as const, reason: `it could not be prepared: ${String(error)}` }));

async function place({ place, now }: LaunchPorts, worker: Worker, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const folder = await prepared(() => place(worker));
  if (!folder.ok) {
    if ("interrupted" in folder) return next(interrupted({ ...worker, ...folder.interrupted }, "workspace", folder.reason, now()));
    return next(withdrawn(worker, folder.reason, now()));
  }
  const placed = { ...worker, ...folder.value };
  const refused = gate(placed, () => {});
  return next(refused === undefined ? placed : withdrawn(worker, refused, now()));
}

async function start({ hostOf, instructionsFor, request, now }: LaunchPorts, worker: Worker, gate: Gate<Worker>): Promise<Answer<Worker>> {
  const said = await prepared(async () => instructionsFor(worker));
  if (!said.ok) return next(withdrawn(worker, said.reason, now()));
  const message = await prepared(() => request(worker, said.value.lines));
  if (!message.ok) return next(withdrawn(worker, message.reason, now()));
  let sent = worker;
  const fate = await startSession(hostOf(worker), message.value, ({ thread, cloudTurn }, issue) => {
    const row: Worker = { ...worker, state: "uncertain", sentAt: now(), knownInstructions: said.value.ids,
      ...(cloudTurn && worker.cloud && { cloud: { ...worker.cloud, turn: cloudTurn } }), ...(thread && { thread: thread.id, digest: thread.digest }) };
    return gate(row, () => {
      sent = row;
      issue();
    });
  }, (session, turn) => {
    if (sent.state !== "uncertain" || !sent.cloud || sent.cloud.turn !== turn || sent.cloud.session) return "launch changed";
    const row = { ...sent, cloud: { ...sent.cloud, session } };
    return gate(row, () => { sent = row; });
  });
  if (fate.kind === "confirmed") return next(arrived(sent, fate.start));
  return fate.kind === "never" || fate.kind === "denied" ? next(withdrawn(sent, fate.reason, now())) : wait(fate.reason);
}

async function lookUp({ hostOf, isGone, now }: RecoveryPorts, worker: Worker): Promise<Answer<Worker>> {
  const fate = await settleStart(hostOf(worker), startOf(worker), worker.sender === undefined || isGone(worker.sender), now);
  const after = afterStart(worker, fate, now());
  return after ? next(after) : wait(fate.kind === "unknown" || fate.kind === "outstanding" ? fate.reason : "somebody stopped it meanwhile");
}
