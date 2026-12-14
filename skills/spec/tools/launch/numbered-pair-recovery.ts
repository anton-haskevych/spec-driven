import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { observeLaunchedPeer } from "../runtime/codex/active-capture";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { sameSession, sameSource } from "../runtime/identity";
import { withWorkspaceLease } from "../workspaces/coordination";
import { interactiveHost } from "./interactive-request-host";
import { currentCheckout } from "./managed";
import { pendingInteractiveLaunches, validRoot, validTarget, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { pairQuestions, pairRecovery } from "./numbered-approval";
import { menuDigest, previewArgs } from "./numbered-choice";
import { menuForCoordination } from "./numbered-menu";
import { numberedPairStatus, type PairObservation, type PairProof } from "./numbered-pair-status";

const held = { kind: "held", dispatch: false } as const;
const stale = { ok: false, reason: "Preserve both reservations and verify the original sender and receivers." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
type Attempt = PairObservation["attempts"][number];
type Status = ReturnType<ReturnType<typeof numberedPairStatus>> | typeof held;
type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;

export interface PairReader {
  read(signal: AbortSignal): Promise<PairObservation | undefined>;
}

function restore(launches: PendingInteractiveLaunch[], proof: PairProof, receipts: unknown[]) {
  if (receipts.length > launches.length || launches.length > 2) return;
  const retained: Attempt[] = [];
  for (const [i, item] of receipts.entries()) {
    const launch = launches[i];
    if (!launch || !isRecord(item) || item.id !== launch.id || (i && !retained[0]?.witness)) return;
    const decision = proof.decisions[i]!;
    const { root, claim, peer } = item;
    if (root !== undefined && (!validRoot(root, launch.target) || !isDeepStrictEqual(root, launch.observed))) return;
    if (claim === undefined) {
      if (!isDeepStrictEqual(item, { id: launch.id, ...(root && { root }) })) return;
      retained.push({ launch, decision });
    } else {
      if (!root || !menuDigest(claim) || !menuDigest(peer) || !isDeepStrictEqual(item, { id: launch.id, root, claim, peer })) return;
      retained.push({ launch, decision, witness: { launch, decision, sender: proof.sender, claim } });
    }
  }
  if (launches.length === 2 && !retained[0]?.witness) return;
  return retained;
}

async function snapshot(host: Host, proof: PairProof, reader?: PairReader, catalogs?: RestartCatalogs) {
  const records = pendingInteractiveLaunches(stateDirIn(host.snapshot.common));
  if (!records.ok || !records.value.length || records.value.length > 2) return;
  const launches: PendingInteractiveLaunch[] = [];
  for (const row of proof.targets.slice(0, records.value.length)) {
    const launch = records.value.find(record => isDeepStrictEqual(row.target, record.target));
    if (!launch || (launch.observed && sameSession(launch.observed.ref, proof.actor))) return;
    launches.push(launch);
  }
  const signal = AbortSignal.timeout(15_000);
  const observation = structuredClone(await reader?.read(signal));
  if (!observation) return { launches };
  if (signal.aborted || !isDeepStrictEqual(observation.attempts.map(row => row.launch), launches)) return;
  const sessions = await host.workspace().refreshSessions();
  if (!sessions.ok || sessions.value.snapshot.coverage.some(row => row.state !== "complete")) return;
  const receipts = [];
  for (const { launch, witness } of observation.attempts) {
    const { id, observed, target } = launch;
    if (!currentCheckout(proof.cwd, target, systemRunner)) return;
    if (!witness) {
      receipts.push({ id, ...(observed && { root: observed }) });
      continue;
    }
    if (!observed) return;
    const peers = sessions.value.snapshot.sessions.filter(row => sameSession(row.ref, observed.ref) || row.cwd === target.cwd);
    const [active] = peers;
    if (peers.length !== 1 || !active || !sameSession(active.ref, observed.ref) || active.cwd !== target.cwd
      || active.parent || active.continuation || active.attention || active.status !== "busy") return;
    const peer = await observeLaunchedPeer(launch, host.snapshot.endpoint, signal, catalogs?.codex);
    if (!peer || signal.aborted) return;
    receipts.push({ id, root: observed, claim: witness.claim, peer: digest(peer) });
  }
  return { launches, observation, receipts };
}

function targetRow(raw: unknown, number: string | undefined) {
  if (!isRecord(raw) || typeof raw.number !== "number" || String(raw.number) !== number || !validTarget(raw.target)
    || raw.target.mode !== "execute" || !sameSource(raw.target.installation.source, LOCAL_CODEX)) return;
  return { number: raw.number, target: raw.target };
}

export async function inspectNumberedPair(argv: readonly string[], reader?: PairReader, catalogs?: RestartCatalogs): Promise<Status> {
  try {
    const args = previewArgs(argv);
    if (!args || args.numbers.length !== 2 || args.host === "claude") return held;
    const menu = menuForCoordination(args);
    const saved = menu?.coordination;
    if (!menu || !isRecord(saved) || !isRecord(saved.recovery) || !Array.isArray(saved.questions)
      || saved.questions.length !== 2 || !saved.questions.every(menuDigest)) return held;
    const { receipts, targets, scope } = saved.recovery;
    if (!Array.isArray(targets) || !Array.isArray(receipts) || !menuDigest(scope)) return held;
    const first = targetRow(targets[0], args.numbers[0]);
    const second = targetRow(targets[1], args.numbers[1]);
    if (!first || !second || first.target.cwd === second.target.cwd || first.target.branch === second.target.branch) return held;
    const turn = { ...menu.turn, confirmations: saved.questions };
    const host = await interactiveHost({ inspect: { pair: [first.target, second.target] } }, args.text, catalogs, turn);
    if (!host.ok || !menu.current()) return held;
    const { decisionBindings, peerBinding: sender } = host.capture;
    if (!sender || decisionBindings?.length !== 2) return held;
    const decisions = [...decisionBindings];
    const rows = [first, second] as const;
    const { questions, preflight } = pairQuestions(host.snapshot, menu, rows, scope, decisions);
    const base = { preflight, sender, questions: questions.map(digest), decisions };
    const state = (entries: readonly object[]) => ({ ...base, recovery: pairRecovery(rows, scope, sender, entries) });
    if (!isDeepStrictEqual(saved, state(receipts))) return held;
    const { cwd, own: actor } = host.snapshot;
    const proof = { ...base, actor, cwd, targets: rows };
    const workspace = host.workspace();
    const result = await withWorkspaceLease<Status>(cwd, systemRunner, async verify => {
      const valid = () => menu.current() && workspace.verifyWriter(verify).ok;
      if (!valid()) return stale;
      const current = await snapshot(host, proof, reader, catalogs);
      if (!current) return stale;
      const { launches, observation } = current;
      const previous = restore(launches, proof, receipts);
      if (!previous) return stale;
      const status = observation ? numberedPairStatus(proof, previous)(observation) : held;
      if (status.kind === "blocked") return stale;
      const next = current.receipts ?? launches.map(({ id, observed }, i) =>
        receipts[i]?.root ? receipts[i] : { id, ...(observed && { root: observed }) });
      if (receipts.some((item, i) => item.peer && item.peer !== next[i]?.peer)) return stale;
      if (!isDeepStrictEqual(current, await snapshot(host, proof, reader, catalogs)) || !await host.valid() || !valid()) return stale;
      if (!isDeepStrictEqual(next, receipts) && !menu.advance({ coordination: state(next) })) return stale;
      return { ok: true, value: status };
    });
    return result.ok ? result.value : held;
  } catch { return held; }
}
