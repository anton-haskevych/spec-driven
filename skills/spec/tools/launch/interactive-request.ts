import { privateReviewRequest, type PrivateReviewPorts, type ReviewResponse } from "./private-review";
import { privatePrepRequest, type PrivatePrepPorts, type PrepResponse } from "./private-prep";
import type { InteractiveMergeOutcome } from "./interactive-merge";
import { privatePrRequest, type PrivatePrPorts } from "./private-pr";
import { isDeepStrictEqual } from "node:util";
import { isPhaseId, normalizePhaseHint } from "../context/request";
import { stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner, type Runner } from "../core/run";
import { planClaudeLaunch } from "../runtime/claude/interactive";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { reconcileInteractiveReceiver } from "../runtime/codex/interactive-receiver";
import { planCodexLaunch } from "../runtime/codex/launch";
import { verifyManagedReuse } from "../trees/managed-effects";
import { runContinuationEntry, type ContinuationDeps } from "./continuation-entry";
import type { InteractiveTarget } from "./interactive";
import { heldRequest, parseHeldRequest, type HeldPrReader } from "./interactive-hold";
import { answer, proposal, registerExecution } from "./interactive-request-approval";
import { inviteClaude, reconcileClaude } from "./interactive-request-claude";
import { interactiveHost } from "./interactive-request-host";
import { planManagedLaunch } from "./managed";
import { inspectLaunchInstallation } from "./managed-terminal";
import { pendingInteractiveLaunches } from "./managed-terminal-state";
import { numberedRequest } from "./numbered-menu";
import { previewArgs } from "./numbered-choice";
import { selectedChoice } from "./selected-choice";
import { launchSelected } from "./selected-launch";
import { previewNumbered } from "./numbered-preview";
import { showMenu } from "./selected-menu";
import { recordNumberedDelivery } from "./numbered-delivery";
import { nextSessions, routeContinuations, singleDelivery } from "./routing";
import { pickTerminal } from "./terminal";
import { installedPort, recordedPort } from "./recorded-port";
export { recordedPort, type RecordedHosts } from "./recorded-port";
import { SPEC_NAME } from "./title";
type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
interface Request {
  stage: "question" | "reply" | "reconcile";
  spec: string;
  phase: string;
  host?: "claude" | "codex";
  hold?: true;
  text: string;
  selection?: NonNullable<ReturnType<typeof numberedRequest>>["selection"];
}
type Response = PrepResponse | ReviewResponse
  | Awaited<ReturnType<typeof launchSelected | typeof previewNumbered>>
  | { ok: true; value: { kind: "observed"; target: InteractiveTarget; outcome?: InteractiveMergeOutcome } }
  | { ok: false; status: "blocked"; reason: string }
  | { ok: false; status: "pending"; acknowledged: boolean; reason: string };

const blocked = (reason: string) => ({ ok: false, status: "blocked", reason } as const);
const pending = (acknowledged: boolean): Response => ({ ok: false, status: "pending", acknowledged,
  reason: "Delivery is unverified. Preserve the reservation and reconcile the original receiver. Do not relaunch." });
const changed = { ok: false, reason: "The active launch approval or assigned checkout changed. Refresh the request." } as const;

export function parseInteractiveRequest(argv: readonly string[]): Request | undefined {
  if (!Array.isArray(argv) || argv.length > 7 || argv.some(arg => typeof arg !== "string")) return;
  const stage = argv[0] === "reply" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  const [launch, mode, spec, phase, flag, host] = args;
  if (launch !== "launch" || mode !== "execute" || !spec || !phase || spec.length > 255 || phase.length > 32
    || !SPEC_NAME.test(spec) || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return;
  if (args.length === 4) return { stage, spec, phase, text: args.join(" ") };
  if (args.length === 6 && flag === "--host" && (host === "claude" || host === "codex"))
    return { stage, spec, phase, host, text: args.join(" ") };
}

function approved(host: Host, question: string) {
  return host.capture.matchesQuestion(question) && host.capture.matchesAnswer(answer);
}

export function controllerRequest(argv: readonly string[]): Request | undefined {
  return parseInteractiveRequest(argv) ?? parseHeldRequest(argv) ?? numberedRequest(argv);
}
type Attempt = Extract<ReturnType<typeof singleDelivery>, { kind: "attempt" }>;

export function originalAttempt<T extends { id: string }>(attempts: T[], expected?: Attempt) {
  const [attempt] = attempts;
  if (attempts.length === 1 && attempt && (!expected || expected.id === attempt.id)) return attempt;
}

async function reconcile(host: Host, request: Request, catalogs?: RestartCatalogs, expected?: Attempt): Promise<Response> {
  const acknowledged = expected?.acknowledged ?? false;
  const { common, endpoint, cwd } = host.snapshot;
  const records = pendingInteractiveLaunches(stateDirIn(common));
  const installation = host.pair.find(i => i.source.runtime === "codex");
  if (!records.ok || !installation) return pending(acknowledged);
  const attempts = records.value.filter(({ target }) => target.mode === "execute" && target.spec === request.spec
    && target.phase === request.phase && target.installation.source.runtime === (request.host ?? "codex"));
  const attempt = originalAttempt(attempts, expected);
  if (request.host === "claude") {
    const target = request.stage === "reconcile" && attempt
      && await reconcileClaude(host, attempt, catalogs?.claude, (observed, witness) => {
        try {
          if (request.selection?.matches(host)) recordNumberedDelivery(host, { ...attempt, observed }, witness);
        } catch { /* Delivery is already verified. Stage A can independently decline a missing pin. */ }
      });
    return target ? { ok: true, value: { kind: "observed", target } } : pending(acknowledged);
  }
  if (!attempt || attempt.observed || (host.recovery && !isDeepStrictEqual(attempt, host.recovery.attempt))
    || !approved(host, proposal(host.snapshot, attempt.target)))
    return pending(acknowledged);
  const { target, id } = attempt;
  const workspace = host.workspace({ branch: target.branch, path: target.cwd });
  let receiver: string | undefined;
  const proof = await reconcileInteractiveReceiver(cwd, id, { workspace, endpoint, installation }, undefined,
    digest => { receiver = digest; }, catalogs?.codex);
  if (!proof.ok || !isDeepStrictEqual(proof.value.target, target) || !receiver
    || !await registerExecution(host, request.text, { ...attempt, observed: proof.value.root }, receiver)) return pending(acknowledged);
  return { ok: true, value: { kind: "observed", target } };
}

type Preview = { target: InteractiveTarget; terminal?: readonly string[] };

export function executeApproval<T>(choice: T, valid: Host["valid"], matches: () => boolean) {
  // Discovery rejects an unobserved reservation. The reserved refresh already verified the active capture.
  const readReservedChoice = (): Result<T> => matches() ? { ok: true, value: choice } : changed;
  return { readReservedChoice, async readApprovedChoice() {
    return await valid() ? readReservedChoice() : changed;
  } };
}

async function prepareLaunch(host: Host, request: Request) {
  const { cwd } = host.snapshot;
  const env = { ...process.env };
  if (request.host === "claude" && !pickTerminal(env)) return blocked("No supported Claude terminal is available.");
  if (request.host === "claude" && pickTerminal(env) === "orca") return blocked("Orca cannot bind a Claude session ID.");
  const observed = await host.workspace().read();
  if (!observed.ok) return blocked(observed.reason);
  const { routing } = observed.value;
  const { board, session } = routing;
  const rows = board.lanes.ready.filter(row => row.spec === request.spec && row.phase === request.phase && row.next === "execute");
  if (rows.length !== 1 || rows[0]?.treeBusy) return blocked("Need one ready phase in an assigned checkout that is not busy.");
  const selection = request.selection;
  const latest = selection ? selection.rows(host, routing) : nextSessions(session, board, rows);
  if (!latest) return blocked(changed.reason);
  const choice = { reply: selection?.number ?? "1", host: request.host, latest };
  const routes = routeContinuations(choice, choice.latest, routing);
  if (!routes.ok) return blocked(routes.reason);
  const selected = routes.value.routes[0];
  if (!selected || !isDeepStrictEqual(selected.request.args, ["execute", request.spec, request.phase])) return blocked(changed.reason);
  const { assignment, request: input } = selected;
  const installation = host.pair.find(i => i.source.runtime === input.source.runtime);
  if (!installation) return blocked(changed.reason);
  const current = host.workspace(assignment);
  const workspace: ContinuationDeps["workspace"] = {
    ...current,
    async read() {
      const refreshed = await current.read();
      if (!refreshed.ok) return refreshed;
      if (selection && !selection.rows(host, refreshed.value.routing)) return changed;
      const latest = routeContinuations(choice, choice.latest, refreshed.value.routing);
      return latest.ok && isDeepStrictEqual(latest.value, routes.value) ? refreshed : changed;
    },
  };
  const preview = await planManagedLaunch<Preview>(cwd, input, assignment, {
    workspace, verifyManagedReuse, inspectInstallation: () => inspectLaunchInstallation(installation),
    plan(req, evidence): Result<Preview> {
      if (req.source.runtime === "codex") {
        const plan = planCodexLaunch(req, evidence);
        return plan.ok ? { ok: true, value: { target: plan.value.target } } : plan;
      }
      const plan = planClaudeLaunch(req, evidence, env);
      return plan.ok ? { ok: true, value: { target: plan.value.target, terminal: plan.value.terminal.argv } } : plan;
    },
  });
  if (!preview.ok) return blocked(preview.reason);
  return { ok: true, preview: preview.value, env, choice, workspace, selection } as const;
}

async function launch(host: Host, request: Request, terminal: Runner, catalogs?: RestartCatalogs): Promise<Response> {
  const prepared = await prepareLaunch(host, request);
  if (!prepared.ok) return prepared;
  const { cwd } = host.snapshot;
  const { preview, env, choice, workspace, selection } = prepared;
  const question = proposal(host.snapshot, preview.target, preview.terminal);
  if (request.stage === "question") {
    if (selection && (!await host.valid() || !selection.advance(host))) return blocked(changed.reason);
    return { ok: true, value: { kind: "question", finalAnswer: question } };
  }
  if (!approved(host, question) || (selection && !selection.advance(host))) return blocked(changed.reason);
  const runner = request.host === "claude" ? inviteClaude(host, preview.target, env, terminal) : terminal;
  const result = await runContinuationEntry(cwd, choice, {
    workspace, portFor: installedPort(host, runner, env),
    ...executeApproval(choice, host.valid, () => approved(host, question) && (!selection || selection.matches(host))),
  });
  const delivery = singleDelivery(result);
  if (delivery.kind === "blocked") return blocked(delivery.reason);
  return delivery.kind === "pending" ? pending(false) : reconcile(host, request, catalogs, delivery);
}

export async function runInteractiveRequest(argv: readonly string[], catalogs?: RestartCatalogs, terminal: Runner = systemRunner,
  reader?: HeldPrReader | PrivatePrPorts | PrivatePrepPorts | PrivateReviewPorts): Promise<Response> {
  try {
    if (reader && "kind" in reader) return reader.kind === "review" ? await privateReviewRequest(argv, reader) : await privatePrepRequest(argv, reader);
    if (reader && "hosts" in reader) return await privatePrRequest(argv, reader, recordedPort);
    if (argv.length === 2 && argv[0] === "next" && argv[1] === "sessions") return await showMenu("next sessions", catalogs);
    const direct = parseInteractiveRequest(argv);
    const reconcileOnly = argv[0] === "reconcile";
    const selected = selectedChoice(reconcileOnly ? argv.slice(1) : argv) ?? (direct?.stage !== "reply" ? direct : undefined);
    if (selected) return await launchSelected(selected, { catalogs, terminal, installedPort, reconcile: reconcileOnly });
    if (direct || argv[0] === "next" || argv[1] === "next") return blocked("Use the original launch or selection.");
    return await confirmedRequest(argv, catalogs, terminal, reader);
  } catch {
    return argv[0] !== "reply" && argv[0] !== "reconcile" ? blocked(changed.reason) : pending(false);
  }
}

// Keep previously issued challenges and their receipts readable by the original protocol.
function confirmationStage(request: Request) {
  if (request.stage !== "reconcile") return request.stage;
  if (request.hold) return { held: request };
  if (request.host === "claude") return { selection: "reply", request: request.text } as const;
  const { spec, phase, text } = request;
  return { selection: "reply", request: text, confirmed: { spec, phase } } as const;
}

export async function confirmedRequest(argv: readonly string[], catalogs?: RestartCatalogs, terminal: Runner = systemRunner,
  reader?: HeldPrReader): Promise<Response> {
  try {
    const preview = previewArgs(argv);
    if (preview) return await previewNumbered(preview, catalogs);
    const request = controllerRequest(argv);
    if (!request) return blocked("Use launch execute with one spec and phase or choose one verified Next sessions row.");
    if (request.hold && !reader) return request.stage === "reconcile" ? pending(false) : blocked("Verified PR evidence required for hold.");
    const stage = confirmationStage(request);
    const host = await interactiveHost(stage, request.text, catalogs, request.selection?.turn);
    if (!host.ok) return request.stage === "reconcile" ? pending(false) : blocked(host.reason);
    if (request.hold && reader) return await heldRequest(host, { ...request, hold: true }, reader, { terminal, catalogs, installedPort });
    if (request.selection && !request.selection.matches(host)) return blocked(changed.reason);
    return request.stage === "reconcile" ? await reconcile(host, request, catalogs)
      : await launch(host, request, terminal, catalogs);
  } catch {
    return argv[0] !== "reply" && argv[0] !== "reconcile" ? blocked(changed.reason) : pending(false);
  }
}
