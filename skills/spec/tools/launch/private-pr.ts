import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { readProofFile } from "../runtime/codex/launch-witness";
import { writerInstance } from "../runtime/codex/writer-instance";
import { saveHeldRecord, type HeldSnapshot } from "./held-record";
import { isDeepStrictEqual } from "node:util";
import { loadRuntimeBoardInputs, type RuntimeBoardRunners } from "../board/load";
import { gitAt, gitCommonDir } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { reconcileInteractiveReceiver, type receiveInteractiveLaunch } from "../runtime/codex/interactive-receiver";
import { sameSource } from "../runtime/identity";
import type { WriterInstallation } from "../runtime/writer-contract";
import type { ManagedTreeDeps } from "../trees/managed-state";
import { activeCaller } from "./continuation-sessions";
import { githubHeldPrReader, githubHeldStatusReader } from "./held-pr-reader";
import { interactiveSelection } from "./interactive";
import { launchPr, preparePr } from "./interactive-hold";
import { simulateInteractiveMerge, type InteractiveMergePort } from "./interactive-merge";
import type { RecordedHosts, recordedPort } from "./interactive-request";
import { answer, proposal } from "./interactive-request-approval";
import { routeWorkspace } from "./interactive-request-host";
import { inspectLaunchInstallation } from "./managed-terminal";
import type { PrHost, PrRequest } from "./pr-inspection";

export interface PrivatePrPorts {
  cwd: string;
  installation: WriterInstallation;
  workspace: Omit<ManagedTreeDeps, "read">;
  board: Omit<RuntimeBoardRunners, "runner">;
  hosts: RecordedHosts;
  receiver?: NonNullable<Parameters<typeof receiveInteractiveLaunch>[0]>;
  capture(): { request: string; binding: string; question?: string; answer?: string; thread?: Record<string, unknown> };
  merge: Omit<InteractiveMergePort, "read">;
}

const blocked = { ok: false, status: "blocked", reason: "Verify this PR and its launch approval." } as const;
const pending = { ok: false, status: "pending", acknowledged: false, reason: "Preserve this PR reservation and reconcile." } as const;

function requestFor(argv: readonly string[]): PrRequest | undefined {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== "string")) return;
  const stage = argv[0] === "reply" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  if (args[0] !== "launch" || args[1] !== "babysit") return;
  const selected = args.at(-2) === "--host" && args.at(-1) === "codex";
  const parsed = interactiveSelection(args.slice(1, selected ? -2 : undefined));
  if (!parsed.ok || parsed.value.mode !== "babysit") return;
  return { ...parsed.value, stage, ...(selected && { host: "codex" as const }), text: args.join(" ") };
}

export function privateHost(ports: PrivatePrPorts, text: string) {
  const { cwd, workspace, installation, hosts } = ports;
  const { runner, own } = workspace;
  const common = gitCommonDir(gitAt(cwd, runner));
  const candidate = inspectLaunchInstallation(installation);
  const captured = structuredClone(ports.capture());
  if (!common.ok || !candidate.ok || !sameSource(installation.source, LOCAL_CODEX) || !sameSource(own.source, LOCAL_CODEX)
    || !captured.binding || captured.request !== text || !hosts.codex.native) return;
  const floor = join(common.value, "spec-board/writer-floor.json");
  const generation = parseJson(readProofFile(floor) ?? "");
  const origin = claimOriginKey(gitAt(cwd, runner));
  if (!isRecord(generation) || typeof generation.generation !== "string" || !generation.generation
    || !origin.ok || !origin.value || !ports.board.remote) return;
  const identity = [writerInstance(floor)];
  const current = () => isDeepStrictEqual(ports.capture(), captured) && isDeepStrictEqual(identity, [writerInstance(floor)]);
  const snapshot = { cwd, common: common.value, endpoint: hosts.codex.endpoint, own, binding: captured.binding, identity,
    generation: generation.generation, originKey: origin.value, holder: ports.board.remote.holder, selected: [candidate.value] };
  const capture = {
    peerBinding: captured.binding,
    matchesQuestion: (text: string) => current() && captured.question === text,
    matchesAnswer: (text: string) => current() && captured.answer === text,
  };
  async function readBoard() {
    if (!current() || !candidate.ok) return blocked;
    const board = await loadRuntimeBoardInputs(cwd, { local: false }, { ...ports.board, runner });
    const live = await workspace.refreshSessions();
    if (!board.ok || !live.ok || !current() || !isDeepStrictEqual(board.value.snapshot, live.value.snapshot)) return blocked;
    if (!activeCaller(live.value.snapshot, own, cwd)) return blocked;
    const observation = { ...board.value, startDirs: live.value.startDirs };
    return routeWorkspace(observation, { cwd, own, runner, selected: [candidate.value] });
  }
  return { snapshot, capture, pair: [installation], valid: async () => current(), workspace: () => ({ ...workspace, readBoard }) };
}

type Prepared = NonNullable<Awaited<ReturnType<typeof preparePr>>>;

async function finish(host: PrHost & { snapshot: HeldSnapshot }, prepared: Prepared, ports: PrivatePrPorts) {
  const { saved, snapshot, pin, workspace, query, installation } = prepared;
  const { target, base, policy } = pin;
  const { cwd, endpoint } = snapshot;
  const heldApproval = host.capture.peerBinding;
  if (!saved || !heldApproval || !ports.receiver || !host.capture.matchesQuestion(proposal(snapshot, target))
    || !host.capture.matchesAnswer(answer)) return pending;
  const { id } = saved.attempt;
  let receiver: string | undefined;
  const verified = await reconcileInteractiveReceiver(cwd, id, { workspace, endpoint, installation, heldApproval }, ports.receiver,
    digest => { receiver = digest; });
  if (!receiver || !verified.ok || !isDeepStrictEqual(verified.value.target, target) || !await host.valid()) return pending;
  if (target.hold) {
    const stored = saveHeldRecord(host, { ...saved.attempt, observed: verified.value.root }, {
      receiver, owner: pin.choice.owner ?? null, reviewedHead: pin.pr.reviewedHead ?? null, base,
    });
    return stored ? { ok: true, value: { kind: "observed", target, outcome: { kind: "held" } } } as const : pending;
  }
  const delivery = { id, root: verified.value.root };
  const { method, deployGate, external } = policy;
  if (!method) return { ok: true, value: { kind: "observed", target, outcome: { kind: "blocked" } } } as const;
  const outcome = await simulateInteractiveMerge({ target, delivery, base, method, deployGate, external }, {
    approval: () => host.capture.matchesAnswer(answer) ? ports.merge.approval() : undefined,
    merge: grant => ports.merge.merge(grant),
    close: () => ports.merge.close(),
    async read() {
      const latest = await githubHeldStatusReader(cwd, ports.board.asyncRunner).read(query, AbortSignal.timeout(5_000));
      if (!latest.ok || !await host.valid()) throw Error("PR observation changed");
      return { ...latest.value, external };
    },
  });
  return { ok: true, value: { kind: "observed", target, outcome } } as const;
}

export async function privatePrRequest(argv: readonly string[], ports: PrivatePrPorts, port: typeof recordedPort) {
  const request = requestFor(argv);
  const host = request && privateHost(ports, request.text);
  const refused = request?.stage === "reconcile" ? pending : blocked;
  if (!request || !host) return refused;
  const reader = githubHeldPrReader(ports.cwd, ports.board.asyncRunner);
  const prepared = await preparePr(host, request, reader);
  if (!prepared) return refused;
  if (prepared.saved) return finish(host, prepared, ports);
  const codex = { ...ports.hosts.codex, heldApproval: host.capture.peerBinding };
  return launchPr(host, request, prepared, {
    env: codex.native.env, portFor: selected => port(ports.cwd, selected, { ...ports.hosts, codex }),
  });
}
