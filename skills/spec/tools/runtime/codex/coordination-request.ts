import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { laneRelease } from "./lane-release";
import { phaseRelease } from "./phase-release";
import { requestRelease, type ReleaseTarget } from "./release-decision";
import { laneRequest, runLaneRequest, type LaneReaders } from "./lane-request";
import { finishLane } from "./scoped-lane";
import type { PhaseBinding } from "./phase-binding";
import { fullCommit } from "../../core/commit";
import { sameActor } from "../../sessions/session-doc";
import { GENERATION } from "../writer-contract";
import { confirmBoardInvocation, endBoardInvocation, startBoardInvocation } from "./board-invocation";
import { validRequest, type BoardRequest } from "./board-invocation-target";
import { recordRoute, runRecordRequest } from "./record-request";
import { parsePrSyncRequest, runPrSyncRequest } from "./pr-sync-request";
import { parseQuestionList } from "./question-list";
import { parseQuestionRequest, runQuestionRequest } from "./question-request";
import { restart } from "./host-restart";
import type { RestartCatalogs } from "./installed-restart";
import { runPlanApply } from "./plan-apply";
import { planRoute } from "./plan-draft";
import { parseJoinMaintenance, runJoinMaintenance } from "./join-maintenance";
import { implicitOrientation, parseManagedRequest, runManagedRequest } from "./managed-request";
import { nativeRebind } from "./native-rebind";
import { structureEdit, type NativeBoardRequest } from "./phase-structure";
import { pendingTaskMessage, recoverTick, type TickTarget } from "./tick-recovery";

type Writer = "restart" | "rebind" | "rollback";
type Request =
  | ({ kind: "release" } & ReleaseTarget)
  | { kind: "lane"; spec: string; reply: boolean; action: "merge-back" | "publish-lane" }
  | { kind: "question"; argv: string[] }
  | NonNullable<ReturnType<typeof recordRoute>>
  | { kind: "pr-status"; argv: string[] }
  | { kind: "recover-tick"; target: TickTarget; reply: boolean }
  | { kind: "plan"; argv: string[] }
  | { kind: "maintenance"; argv: string[] }
  | { kind: "writers"; stage: "question" | "reply"; action: Writer }
  | { kind: "board"; stage: "question"; request: NativeBoardRequest }
  | { kind: "board"; stage: "reply" }
  | { kind: "phase"; argv: string[] };
type Confirmed = Awaited<ReturnType<typeof confirmBoardInvocation>>;
type End = Awaited<ReturnType<typeof endBoardInvocation>>;
type Published = { change: "joined"; board: string; main: string } | { change: "landed"; board: string };
type LaneResponse = Awaited<ReturnType<typeof finishLane>> | Awaited<ReturnType<typeof runLaneRequest>>;
type Response =
  | Extract<Awaited<ReturnType<typeof requestRelease>>, { ok: true }>
  | Extract<LaneResponse, { ok: true }>
  | Extract<Awaited<ReturnType<typeof runQuestionRequest>>, { ok: true }>
  | Awaited<ReturnType<typeof runRecordRequest>>
  | Extract<Awaited<ReturnType<typeof runPrSyncRequest>>, { ok: true }>
  | Awaited<ReturnType<typeof recoverTick>>
  | NonNullable<ReturnType<typeof pendingTaskMessage>>
  | Extract<Awaited<ReturnType<typeof runJoinMaintenance | typeof runPlanApply>>, { ok: true }>
  | Awaited<ReturnType<typeof runManagedRequest>>
  | { ok: true; value: { kind: "question"; action: Writer | NativeBoardRequest["action"]; finalAnswer: string } }
  | { ok: true; value: { kind: "writers"; action: Writer; state: "paired" | "claude-only" } }
  | { ok: true; value: { kind: "board-ended"; published: Published; ended: string } }
  | { ok: false; status: "pending-end"; published: Published; reason: string };

const invalid = { ok: false, status: "blocked", reason:
  "Use one writer, board or phase request. Confirm only the matching pending operation." } as const;
const reconcile = (reason: string) => ({ ok: false, status: "reconcile", reason } as const);

function board(args: readonly string[]): BoardRequest | undefined {
  const [mode, spec, action, first, second] = args;
  const scoped = args.at(-2) === "--from" && (action === "edit" || action === "drop" || action === "move");
  if (!spec || Buffer.byteLength(spec) > 255 || args.some((arg, i) => !arg.isWellFormed()
    || (arg.startsWith("--") && !(scoped && i === args.length - 2))
    || Buffer.byteLength(arg) > 4096)) return;
  if (mode === "join" && args.length === 2) return { action: "join", spec };
  if (mode !== "update" || !first) return;
  const scope = scoped ? { from: args.at(-1)! } : {};
  const count = args.length - (scoped ? 2 : 0);
  if (action === "drop" && count === 4) return { action, spec, task: first, ...scope };
  if (!second || count !== 5) return;
  switch (action) {
    case "edit": return { action, spec, task: first, text: second, ...scope };
    case "move": return { action, spec, task: first, to: second, ...scope };
    case "add": return { action, spec, phase: first, text: second };
    case "rename": return { action, spec, phase: first, title: second };
    case "add-dependency":
    case "remove-dependency": return { action, spec, phase: first, prerequisite: second };
  }
}

function tick(argv: readonly string[]): string[] | undefined {
  const reply = argv[0] === "reply";
  const [phase, action, spec, id, task, ...flags] = reply ? argv.slice(1) : argv;
  if (phase !== "phase" || action !== "tick" || !spec || !id || !task
    || (flags.length && (flags.length !== 2 || flags[0] !== "--evidence"))) return;
  const update = [...(reply ? ["reply"] : []), "update", spec, id, "--task", task, ...flags];
  if (parseManagedRequest(update)) return update;
}

export function parseCoordinationRequest(argv: readonly string[]): Request | undefined {
  if (!Array.isArray(argv)) return;
  if (planRoute(argv)) return { kind: "plan", argv: [...argv] };
  const record = recordRoute(argv);
  if (record) return record;
  if (parseQuestionRequest(argv) || parseQuestionList(argv) || (argv.length === 2 && argv[0] === "reply" && argv[1] === "question"))
    return { kind: "question", argv: [...argv] };
  if (parsePrSyncRequest(argv))
    return { kind: "pr-status", argv: [...argv] };
  if (argv.length <= 8) {
    if (argv.at(-1) === "--recover") {
      const reply = argv[0] === "reply";
      const args = tick(argv.slice(reply ? 1 : 0, -1));
      const request = args && parseManagedRequest(args);
      if (request?.action === "update" && !request.evidence) {
        const { spec, phase, task } = request;
        return { kind: "recover-tick", target: { spec, phase, task }, reply };
      }
      return;
    }
    const update = tick(argv);
    if (update) return { kind: "phase", argv: update };
  }
  if (argv[0] === "phase") {
    const edit = structureEdit(argv);
    if (edit) return { kind: "board", stage: "question", request: { action: "phase", spec: edit.intent.spec, args: [...argv] } };
    return;
  }
  if (!argv.length || argv.length > 8) return;
  const args = [...argv];
  if (args.some(arg => typeof arg !== "string")) return;
  const release = laneRequest(args.slice(0, -1), "release");
  const phase = args.at(-1);
  if (release && phase && phase.length <= 32 && isPhaseId(phase) && normalizePhaseHint(phase) === phase)
    return { kind: "release", phase, ...release };
  for (const action of ["merge-back", "publish-lane"] as const) {
    const request = laneRequest(args, action);
    if (request) return { kind: "lane", action, ...request };
  }
  if (parseJoinMaintenance(args) || (args.length === 2 && args[0] === "reply" && (args[1] === "tidy" || args[1] === "from-tree")))
    return { kind: "maintenance", argv: args };
  if (parseManagedRequest(args) || implicitOrientation(args)) return { kind: "phase", argv: args };
  const reply = args[0] === "reply";
  if (reply && args.length === 2 && args[1] === "board") return { kind: "board", stage: "reply" };
  const [action, target, ...extra] = reply ? args.slice(1) : args;
  if ((action === "restart" || action === "rebind" || action === "rollback") && target === "writers" && !extra.length)
    return { kind: "writers", stage: reply ? "reply" : "question", action };
  if (reply) return;
  const request = board(args);
  if (validRequest(request)) return { kind: "board", stage: "question", request };
}

function publication(result: Confirmed): Published | undefined {
  if (!result.ok) return;
  const { value } = result;
  if (value.kind === "joined" && fullCommit(value.sha) && fullCommit(value.main))
    return { change: value.kind, board: value.sha, main: value.main };
  if (value.kind === "landed" && fullCommit(value.sha)) return { change: value.kind, board: value.sha };
}

export function boardDelivery(result: Confirmed, end?: End): Response {
  if (!result.ok) return reconcile(result.reason);
  const published = publication(result);
  if (!published) return reconcile("Verify the board and origin before continuing. No standalone change was confirmed.");
  if (result.mayEnd === true && result.attemptedBy && end?.ok && end.value.kind === "ended"
    && sameActor(result.attemptedBy, end.value.actor) && fullCommit(end.value.sha) && end.value.sha !== published.board)
    return { ok: true, value: { kind: "board-ended", published, ended: end.value.sha } };
  const detail = end && !end.ok ? " " + end.reason : "";
  return { ok: false, status: "pending-end", published,
    reason: "The board change landed. Keep this session open and verify its registration before archive. Do not publish again." + detail };
}

async function confirmBoard(readers?: RestartCatalogs): Promise<Response> {
  const result = await confirmBoardInvocation(readers);
  if (!result.ok || !result.mayEnd || !result.attemptedBy || !publication(result)) return boardDelivery(result);
  const joined = result.value.kind === "joined" ? { sha: result.value.sha, main: result.value.main } : undefined;
  try { return boardDelivery(result, await endBoardInvocation(readers, joined)); }
  catch { return boardDelivery(result); }
}

async function writers(request: Extract<Request, { kind: "writers" }>, readers?: RestartCatalogs): Promise<Response> {
  const { stage, action } = request;
  const result = action === "restart" ? await restart(stage, readers, "restart writers") : await nativeRebind(stage, action, readers);
  if (!result.ok) return stage === "question" ? { ...result, status: "blocked" } : reconcile(result.reason);
  if (stage === "question") return typeof result.value === "string" && !GENERATION.test(result.value)
    ? { ok: true, value: { kind: "question", action, finalAnswer: result.value } } : invalid;
  const valid = action === "rollback" ? result.value === true : typeof result.value === "string" && GENERATION.test(result.value);
  if (!valid) return reconcile("Verify the local writer state before proceeding.");
  return { ok: true, value: { kind: "writers", action, state: action === "rollback" ? "claude-only" : "paired" } };
}

async function release(input: ReleaseTarget, readers?: RestartCatalogs | LaneReaders, phase?: PhaseBinding): Promise<Response> {
  if (process.env.GIT_ALLOW_PROTOCOL !== "file" || (phase === undefined) === (readers === undefined)) return invalid;
  const selection = phase ? await phaseRelease(input, phase)
    : readers && "lane" in readers && "board" in readers ? await laneRelease(input, readers) : undefined;
  const result = await requestRelease(selection, input);
  return result.ok ? result : reconcile(result.reason);
}

export async function runCoordinationRequest(argv: readonly string[], readers?: RestartCatalogs | LaneReaders, phase?: PhaseBinding): Promise<Response> {
  const input = parseCoordinationRequest(argv);
  if (!input) return invalid;
  try {
    if (input.kind === "release") return await release(input, readers, phase);
    if (input.kind === "phase" || input.kind === "recover-tick") {
      if ((readers && "lane" in readers) || (phase !== undefined && (!phase || readers))) return invalid;
      if (input.kind === "recover-tick") return recoverTick(input.target, input.reply, readers, phase);
      const result = await runManagedRequest(input.argv, readers, phase);
      if (!result.ok && result.status === "reconcile") {
        const request = parseManagedRequest(input.argv);
        if (request?.action === "update") return pendingTaskMessage(request, phase) ?? result;
      }
      return result;
    }
    if (phase !== undefined) return invalid;
    if (input.kind === "lane") {
      if (!readers || !("lane" in readers) || !("board" in readers)) return invalid;
      const result = input.action === "merge-back" ? await runLaneRequest(argv, readers)
        : input.reply ? invalid : await finishLane(input.spec, readers);
      if (result.ok) return result;
      return input.reply || input.action === "publish-lane" ? reconcile(result.reason) : { ...result, status: "blocked" };
    }
    if (readers && "lane" in readers) return invalid;
    if (input.kind === "field" || input.kind === "sync" || input.kind === "card") return await runRecordRequest(input, readers);
    if (input.kind === "question") {
      const result = await runQuestionRequest(input.argv, readers);
      if (result.ok) return result;
      return input.argv[0] === "reply" || "uncertain" in result ? reconcile(result.reason) : { ...result, status: "blocked" };
    }
    if (input.kind === "pr-status") {
      if (!readers || !("board" in readers)) return invalid;
      const result = await runPrSyncRequest(input.argv, readers);
      if (result.ok) return result;
      return "uncertain" in result ? reconcile(result.reason) : { ...result, status: "blocked" };
    }
    if (input.kind === "maintenance" || input.kind === "plan") {
      const run = input.kind === "plan" ? runPlanApply : runJoinMaintenance;
      const result = await run(input.argv, readers);
      if (result.ok) return result;
      return input.kind === "plan" || input.argv[0] === "reply" ? reconcile(result.reason) : { ...result, status: "blocked" };
    }
    if (input.kind === "writers") return await writers(input, readers);
    if (input.stage === "reply") return await confirmBoard(readers);
    const question = await startBoardInvocation(input.request, readers);
    if ("result" in question) return boardDelivery(question.result, question.end);
    if (!question.ok) return { ...question, status: "blocked" };
    return { ok: true, value: { kind: "question", action: input.request.action, finalAnswer: question.value } };
  } catch { return reconcile("Keep the session open. Verify the prior operation and writer state before retrying."); }
}

if (import.meta.main) {
  const result = await runCoordinationRequest(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
