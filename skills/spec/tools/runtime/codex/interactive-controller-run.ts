import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { readHolder } from "../../claims/remote";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { PrivateReviewPorts } from "../../launch/private-review";
import type { PrivatePrepPorts } from "../../launch/private-prep";
import type { PrivatePrPorts } from "../../launch/private-pr";
import type { InteractiveTarget } from "../../launch/interactive";
import type { HeldPrReader } from "../../launch/interactive-hold";
import { confirmedRequest, controllerRequest, runInteractiveRequest } from "../../launch/interactive-request";
import { executionApproval, executionFile } from "../../launch/interactive-request-approval";
import { pendingInteractiveLaunches } from "../../launch/managed-terminal-state";

import { previewArgs } from "../../launch/numbered-choice";
import { readNumberedPeer } from "../../launch/numbered-peer";
import { sameSource } from "../identity";
import type { RestartCatalogs } from "./installed-restart";
import { receiveInteractiveLaunch } from "./interactive-receiver";
import { runReceivedExecute } from "./interactive-receiver-execute";
import { pendingReceiver, readProofFile } from "./launch-witness";
import { entryFile } from "./managed-entry-intent";
import { handoffWithMenu } from "./managed-request";

type Request = NonNullable<ReturnType<typeof controllerRequest>>;
type Response = Awaited<ReturnType<typeof runInteractiveRequest | typeof runReceivedExecute | typeof handoffWithMenu>>
  | { ok: true; value: { kind: "observed"; target: InteractiveTarget; peer: Awaited<ReturnType<typeof readNumberedPeer>> } }
  | { ok: true; value: { kind: "witnessed"; target: InteractiveTarget } } | typeof pending;
const pending = { ok: false, status: "pending",
  reason: "Receiver entry is unconfirmed. Preserve the reservation and inspect the original session. Do not relaunch." } as const;

async function waitFor(file: string, signal: AbortSignal) {
  while (!signal.aborted) {
    if (readProofFile(file)) return true;
    await Bun.sleep(250);
  }
  return false;
}

function attemptFor(common: string, request: Request) {
  const records = pendingInteractiveLaunches(stateDirIn(common));
  if (!records.ok) return;
  const rows = records.value.filter(({ target }) => (request.hold ? target.mode === "babysit" && target.hold : target.mode === "execute")
    && target.spec === request.spec
    && target.phase === request.phase && sameSource(target.installation.source, LOCAL_CODEX));
  if (rows.length === 1) return rows[0];
}

async function receive(catalogs?: RestartCatalogs): Promise<Response> {
  const cwd = realpathSync(process.cwd());
  const reservation = pendingReceiver(cwd);
  if (!reservation) return pending;
  const held = reservation.attempt.target;
  if (held.mode === "babysit" && held.hold) {
    const witnessed = await receiveInteractiveLaunch(undefined, catalogs?.codex);
    return witnessed.ok ? { ok: true, value: { kind: "witnessed", target: held } } : pending;
  }
  if (held.mode !== "execute") return pending;
  const common = gitCommonDir(gitAt(cwd, systemRunner));
  if (!common.ok || stateDirIn(common.value) !== reservation.state) return pending;
  const { id, target } = reservation.attempt;
  const proof = await receiveInteractiveLaunch(undefined, catalogs?.codex);
  if (!proof.ok || !await waitFor(executionFile(common.value, id), AbortSignal.timeout(60_000))) return pending;
  const latest = pendingInteractiveLaunches(reservation.state);
  if (!latest.ok || !latest.value.some(row => row.id === id && row.observed && isDeepStrictEqual(row.target, target))) return pending;
  return runReceivedExecute(catalogs);
}

async function controller(argv: string[], request: Request, catalogs?: RestartCatalogs, reader?: HeldPrReader): Promise<Response> {
  let result = await confirmedRequest(argv, catalogs, undefined, reader);
  if (request.stage === "question" || request.host === "claude" || (!result.ok && result.status === "blocked")) return result;
  if (request.hold && request.stage === "reconcile" && !result.ok) return result;
  const cwd = realpathSync(process.cwd());
  const git = gitAt(cwd, systemRunner);
  const common = gitCommonDir(git);
  if (!common.ok) return pending;
  const attempt = attemptFor(common.value, request);
  if (!attempt) return pending;
  const signal = AbortSignal.timeout(150_000);
  if (!result.ok) {
    const state = stateDirIn(common.value);
    if (attempt.observed || !readProofFile(join(state, "launch-delivery-" + attempt.id + ".json"))) return result;
    if (!await waitFor(join(state, "launch-witness-" + attempt.id + ".json"), signal)) return result;
    result = await confirmedRequest(["reconcile", ...argv.slice(1)], catalogs, undefined, reader);
  }
  if (!result.ok || result.value.kind !== "observed" || !isDeepStrictEqual(result.value.target, attempt.target)) return pending;
  const observed = attemptFor(common.value, request);
  if (!observed?.observed || observed.id !== attempt.id || !isDeepStrictEqual(observed.target, attempt.target)) return pending;
  if (request.hold) return result;
  const entry = entryFile(git, observed.observed.ref, observed.target);
  if (!entry.ok || !await waitFor(entry.value + ".installed", signal)) return pending;
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value) return pending;
  const approval = executionApproval(common.value, observed.observed.ref, readHolder(git, hostname()), origin.value, observed,
    catalogs?.codex, true);
  if (!approval?.current()) return pending;
  if (!request.selection?.turn.preview) return result;
  const peer = await readNumberedPeer(argv.slice(1), catalogs);
  return { ok: true, value: { ...result.value, peer } };
}

export async function runInteractiveController(argv: readonly string[], catalogs?: RestartCatalogs, reader?: HeldPrReader,
  ports?: PrivatePrPorts | PrivatePrepPorts | PrivateReviewPorts): Promise<Response> {
  try {
    if (ports) {
      if ("kind" in ports || argv.length !== 1 || argv[0] !== "receive") return await runInteractiveRequest(argv, undefined, undefined, ports);
      const native = ports.receiver;
      const target = native && pendingReceiver(native.cwd)?.attempt.target;
      if (!native || target?.mode !== "babysit") return pending;
      const seen = await receiveInteractiveLaunch(native);
      return seen.ok ? { ok: true, value: { kind: "witnessed", target } } : pending;
    }
    const args = argv[0] === "reconcile" ? argv.slice(1) : argv;
    if (args[0] === "next" || (args[0] === "launch" && args[1] === "execute")) return await runInteractiveRequest(argv, catalogs);
    if (argv[0] === "reply" && (argv[1] === "next" || argv[2] === "execute"))
      return { ok: false, status: "blocked", reason: "Use the original request." };
    return await confirmedController(argv, catalogs, reader);
  } catch { return pending; }
}

export async function confirmedController(argv: readonly string[], catalogs?: RestartCatalogs, reader?: HeldPrReader): Promise<Response> {
  try {
    if (argv.length === 1 && argv[0] === "receive") return await receive(catalogs);
    if (argv[0] === "reply" && argv[1] === "handoff") return await handoffWithMenu(argv, catalogs);
    if (previewArgs(argv)) return confirmedRequest(argv, catalogs);
    const request = controllerRequest(argv);
    if (!request) return { ok: false, status: "blocked", reason: "Use the exact approved launch request or receive in its new session." };
    return await controller([...argv], request, catalogs, reader);
  } catch { return pending; }
}
