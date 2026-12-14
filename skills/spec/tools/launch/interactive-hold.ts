import { isDeepStrictEqual } from "node:util";
import { stateDirIn } from "../core/git";
import type { Env } from "../core/env";
import type { Runner } from "../core/run";
import { planClaudeLaunch } from "../runtime/claude/interactive";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { reconcileInteractiveReceiver } from "../runtime/codex/interactive-receiver";
import { planCodexLaunch } from "../runtime/codex/launch";
import { pendingReceiver, witnessedRoot } from "../runtime/codex/launch-witness";
import type { SessionRef } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { verifyManagedReuse } from "../trees/managed-effects";
import { runContinuationEntry, type ContinuationDeps } from "./continuation-entry";
import { saveHeldRecord } from "./held-record";
import { interactiveSelection, type InteractiveTarget } from "./interactive";
import { answer, proposal } from "./interactive-request-approval";
import { inviteClaude, reconcileClaude } from "./interactive-request-claude";
import type { interactiveHost } from "./interactive-request-host";
import { inspectLaunchInstallation } from "./managed-terminal";
import { pendingInteractiveLaunches } from "./managed-terminal-state";
import { planManagedLaunch } from "./managed";
import { singleDelivery } from "./routing";
import { pickTerminal } from "./terminal";
import { inspectPr, type HeldPrReader, type PrHost, type PrRequest } from "./pr-inspection";
export type { HeldPrReader, HeldPrQuery } from "./pr-inspection";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
type Request = PrRequest & { hold: true };
type Preview = { target: InteractiveTarget; terminal?: readonly string[] };
const blocked = { ok: false, status: "blocked", reason: "Verify the exact PR, open group, assigned checkout and launch approval." } as const;
const pending = (acknowledged = false) => ({ ok: false, status: "pending", acknowledged,
  reason: "PR delivery unconfirmed. Preserve the reservation and reconcile the same request. Do not relaunch." } as const);

export function parseHeldRequest(argv: readonly string[]): Request | undefined {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== "string")) return;
  const stage = argv[0] === "reply" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  if (args[0] !== "launch" || args[1] !== "babysit" || args[4] !== "hold") return;
  const parsed = interactiveSelection(args.slice(1, 5));
  if (!parsed.ok || parsed.value.mode !== "babysit" || !parsed.value.hold) return;
  const { spec, phase } = parsed.value;
  const host = args[6];
  if (args.length === 5) return { stage, spec, phase, hold: true, text: args.join(" ") };
  if (args.length === 7 && args[5] === "--host" && (host === "claude" || host === "codex"))
    return { stage, spec, phase, hold: true, text: args.join(" "), host };
}

function reservation(host: PrHost, request: PrRequest) {
  const saved = pendingInteractiveLaunches(stateDirIn(host.snapshot.common));
  if (!saved.ok) return;
  const attempts = saved.value.filter(({ target }) => target.mode === "babysit" && (!request.hold || target.hold) && target.spec === request.spec
    && target.group === request.phase && target.installation.source.runtime === (request.host ?? "codex"));
  const [attempt] = attempts;
  if (!attempt || attempt.observed || attempts.length !== 1) return;
  if (request.host === "claude") return { attempt, receiver: legacyClaudeRef(attempt.id) };
  const pending = pendingReceiver(attempt.target.cwd);
  const proof = pending && isDeepStrictEqual(attempt, pending.attempt) && witnessedRoot(pending);
  if (proof) return { attempt, receiver: proof.root.ref };
}

interface HeldDelivery {
  terminal: Runner;
  catalogs?: RestartCatalogs;
  installedPort(host: Host, runner: Runner, env: Env, heldApproval: string): ContinuationDeps["portFor"];
}
export async function preparePr(host: PrHost, request: PrRequest, reader: HeldPrReader) {
  const checking = request.stage === "reconcile";
  const saved = checking ? reservation(host, request) : undefined;
  if (checking && !saved) return;
  const initial = await inspectPr(host, request, reader, { receiver: saved?.receiver });
  if (!initial) return;
  const { pin, assignment, input } = initial;
  const installation = host.pair.find(row => row.source.runtime === input.source.runtime);
  if (!installation || (saved && !isDeepStrictEqual(pin.target, saved.attempt.target))) return;
  const snapshot = { ...host.snapshot, held: pin };
  const current = host.workspace(assignment);
  const refresh = async (idle?: SessionRef) => {
    const latest = await inspectPr(host, request, reader, { receiver: idle ?? saved?.receiver, surface: current, idle: !!idle });
    if (latest && isDeepStrictEqual(latest.pin, pin) && isDeepStrictEqual(latest.input, input)) return latest;
  };
  const workspace = {
    ...current,
    async read() {
      const next = !checking && await refresh();
      return next ? { ok: true, value: next.observed } as const : blocked;
    },
    async refreshSessions() {
      if (!await refresh() || !await host.valid()) return blocked;
      return current.refreshSessions();
    },
  };
  async function refreshPr(root: SessionRef) {
    if (!await refresh(root)) return blocked;
    return current.refreshSessions();
  }
  return { ...initial, saved, snapshot, workspace, refreshPr, installation };
}

type Prepared = NonNullable<Awaited<ReturnType<typeof preparePr>>>;

export async function launchPr(host: PrHost, request: PrRequest, prepared: Prepared, delivery: {
  env: Env; portFor: ContinuationDeps["portFor"];
}) {
  const { snapshot, workspace, refreshPr, input, assignment, installation, pin: { choice, target } } = prepared;
  const { cwd } = snapshot;
  const { env, portFor } = delivery;
  const preview = await planManagedLaunch<Preview>(cwd, input, assignment, {
    workspace, verifyManagedReuse, inspectInstallation: () => inspectLaunchInstallation(installation),
    plan(req, evidence) {
      if (req.source.runtime === "codex") return planCodexLaunch(req, evidence);
      const plan = planClaudeLaunch(req, evidence, env);
      return plan.ok ? { ok: true, value: { target: plan.value.target, terminal: plan.value.terminal.argv } } : plan;
    },
  });
  if (!preview.ok || !isDeepStrictEqual(preview.value.target, target)) return blocked;
  const question = proposal(snapshot, target, preview.value.terminal);
  if (request.stage === "question") return { ok: true, value: { kind: "question", finalAnswer: question } } as const;
  const approved = () => host.capture.matchesQuestion(question) && host.capture.matchesAnswer(answer);
  if (!approved() || !host.capture.peerBinding) return blocked;
  const result = await runContinuationEntry(cwd, choice, {
    workspace, portFor, refreshPr,
    readReservedChoice: () => approved() ? { ok: true, value: choice } : blocked,
    readApprovedChoice: async () => approved() && await host.valid() ? { ok: true, value: choice } : blocked,
  });
  return singleDelivery(result).kind === "blocked" ? blocked : pending(result.ok);
}

export async function heldRequest(host: Host, request: Request, reader: HeldPrReader, delivery: HeldDelivery) {
  const env = { ...process.env };
  const checking = request.stage === "reconcile";
  if (request.host === "claude" && (!pickTerminal(env) || pickTerminal(env) === "orca")) return checking ? pending() : blocked;
  const prepared = await preparePr(host, request, reader);
  if (!prepared) return checking ? pending() : blocked;
  const { saved, workspace, installation, pin, pin: { choice, target } } = prepared;
  const snapshot = { ...host.snapshot, held: pin };
  const { cwd, endpoint } = snapshot;
  const bound = { ...host, snapshot, workspace: () => ({
    ...host.workspace(prepared.assignment), read: workspace.read, refreshSessions: workspace.refreshSessions,
  }) };
  const heldApproval = host.capture.peerBinding;
  if (saved) {
    if (!heldApproval || !isDeepStrictEqual(target, saved.attempt.target)) return pending();
    let root: typeof saved.attempt.observed;
    let receiver: string | undefined;
    if (request.host === "claude") {
      const observed = await reconcileClaude(bound, saved.attempt, delivery.catalogs?.claude, (session, witness) => {
        root = session;
        receiver = witness;
      });
      if (!isDeepStrictEqual(target, observed)) return pending();
    } else {
      if (!host.capture.matchesQuestion(proposal(snapshot, target)) || !host.capture.matchesAnswer(answer)) return pending();
      const observed = await reconcileInteractiveReceiver(cwd, saved.attempt.id,
        { workspace, endpoint, installation, heldApproval }, undefined, digest => { receiver = digest; }, delivery.catalogs?.codex);
      if (!observed.ok || !isDeepStrictEqual(target, observed.value.target)) return pending();
      root = observed.value.root;
    }
    if (!root || !receiver || !await host.valid()) return pending();
    const stored = saveHeldRecord(host, { ...saved.attempt, observed: root }, {
      receiver, owner: choice.owner ?? null, reviewedHead: pin.pr.reviewedHead ?? null, base: pin.base,
    });
    return stored ? { ok: true, value: { kind: "observed", target } } as const : pending();
  }
  if (request.stage === "reply" && !heldApproval) return blocked;
  return launchPr(host, request, prepared, { env, portFor: selected =>
    delivery.installedPort(host, inviteClaude(bound, target, env, delivery.terminal), env, heldApproval!)(selected) });
}
