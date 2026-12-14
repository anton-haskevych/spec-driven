import { isDeepStrictEqual } from "node:util";
import { buildRuntimeBoard } from "../board/runtime-board";
import { prClaimGroup } from "../claims/pr-claim";
import { fullCommit } from "../core/commit";
import { gitAt } from "../core/git";
import { ownerOf } from "../core/people";
import type { Result } from "../core/result";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { prBranch } from "../plan/docs/pr-doc";
import { specLayout } from "../pr/groups";
import { currentCheckout } from "./managed";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { interactiveTarget, type LaunchEvidence } from "./interactive";
import { planInteractivePr, type InteractivePrEvidence } from "./interactive-pr";
import { inspectLaunchInstallation } from "./managed-terminal";
import { launchLayout } from "./published";
import { selectInstallation } from "./routing";
import type { RuntimeBoardInputs } from "../board/load";
import type { ManagedTarget, ManagedTreeDeps, ManagedTreeObservation } from "../trees/managed-state";
import type { WriterInstallation } from "../runtime/writer-contract";
import type { RoutingEvidence } from "./routing";
import { prPolicy } from "./pr-policy";

type PrObservation = RuntimeBoardInputs & ManagedTreeObservation & { routing: RoutingEvidence };
type PrSurface = Omit<ManagedTreeDeps, "read"> & { readBoard(): Promise<Result<PrObservation>> };
export interface PrHost {
  snapshot: { cwd: string; common: string; endpoint: string };
  pair: readonly WriterInstallation[];
  workspace(target?: ManagedTarget): PrSurface;
  valid(): Promise<boolean | undefined>;
  capture: { peerBinding?: string; matchesQuestion(question: string): boolean; matchesAnswer(answer: string): boolean };
}
export type PrRequest = { stage: "question" | "reply" | "reconcile"; spec: string; phase: string; text: string;
  hold: boolean; host?: "claude" | "codex" };
type Pr = InteractivePrEvidence["pr"];
export interface HeldPrQuery {
  origin: string;
  branch: string;
  head: string;
  number: number;
  base: { branch: string; head: string };
  spec: string;
  group: string;
  published: SpecState;
  checkout: SpecState;
  nodes: ReadonlyMap<string, SpecNode>;
  duplicates: readonly string[];
}

export interface HeldPrReader {
  read(query: HeldPrQuery, signal: AbortSignal): Promise<Result<Pr>>;
}

export async function readPr(reader: HeldPrReader, query: HeldPrQuery) {
  const signal = AbortSignal.timeout(5_000);
  const timeout = Promise.withResolvers<undefined>();
  const expired = () => timeout.resolve(undefined);
  signal.addEventListener("abort", expired, { once: true });
  try {
    const result = await Promise.race([reader.read(query, signal), timeout.promise]);
    if (result?.ok && !signal.aborted) return structuredClone(result.value);
  } finally { signal.removeEventListener("abort", expired); }
}

function availableReceiver(seen: PrObservation, receiver: SessionRef, cwd: string, status: "idle" | "busy") {
  const roots = seen.snapshot.sessions.filter(s => sameSession(s.ref, receiver));
  const [root] = roots;
  return roots.length === 1 && root && root.cwd === cwd && root.status === status && !root.parent
    && !root.continuation && !root.attention && !seen.sessionDocs.some(doc => sameSession(doc.ref, receiver));
}

export async function inspectPr(host: PrHost, request: PrRequest, reader: HeldPrReader, scope: {
  receiver?: SessionRef; surface?: PrSurface; idle?: boolean;
} = {}) {
  const { receiver, surface = host.workspace() } = scope;
  const seen = await surface.readBoard();
  if (!seen.ok) return;
  const { spec, phase: group } = request;
  const { routing, prs, plans, nodes, states, documents, remoteDocuments, counts } = seen.value;
  const node = nodes.get(spec);
  const published = states.get(spec);
  const branch = prBranch(spec, group);
  const matches = routing.targets.filter(tree => tree.branch === branch);
  const [tree] = matches;
  if (!node || !published || !tree || matches.length !== 1 || !remoteDocuments
    || prs === "local" || !prs.ok || plans.pending || counts.unknownBase || counts.unreadable) return;
  const { record } = plans;
  if (record.kind === "newer" || (record.kind === "none" && record.problem !== undefined)
    || (record.kind === "read" && (!record.live || record.view.tip.kind !== "at" || !fullCommit(record.view.tip.sha)))) return;
  const recordHead = record.kind === "read" && record.view.tip.kind === "at" ? record.view.tip.sha : null;
  const { path: cwd, head, base } = tree;
  const claims = [...documents, ...remoteDocuments.map(row => row.document)];
  if (claims.some(({ claim }) => claim.workspace === cwd || claim.branch === branch
    || (claim.spec === spec && (prClaimGroup(claim.phase) === group
      || published.phases.some(p => p.id === claim.phase && p.edges.pr === group))))) return;
  if (receiver && (claims.some(({ claim }) => sameSession(claim.ref, receiver))
    || !availableReceiver(seen.value, receiver, cwd, scope.idle ? "idle" : "busy"))) return;
  const open = prs.value.filter(row => row.branch === branch && row.state === "OPEN");
  const [listed] = open;
  if (!listed || open.length !== 1 || listed.draft || !listed.checks || listed.headRefOid !== head
    || prs.value.some(row => row !== listed && row.number === listed.number && row.state === "OPEN")) return;
  const number = listed.number;
  if (plans.isJoined(spec)) {
    const rows = seen.value.prDocs.get(spec)?.filter(row => row.group === group);
    const doc = rows?.[0];
    if (!doc || rows?.length !== 1 || doc.number !== number || doc.branch !== branch || doc.headRefOid !== head
      || (doc.state !== "open" && doc.state !== "green")) return;
  }
  const checkout = launchLayout(cwd, plans, spec, { group });
  if (!checkout.ok) return;
  const query = { origin: base.url, branch, head, number, base: { branch: base.branch, head: base.head },
    spec, group, published, checkout: checkout.value.state, nodes, duplicates: counts.duplicates };
  const policy = prPolicy(gitAt(cwd, surface.runner), base.head, head);
  const detail = policy && await readPr(reader, query);
  if (!detail || !policy || detail.checksHead !== head) return;
  const pr = { ...detail, external: policy.external };
  if (pr.url !== listed.url || !pr.url || (listed.review ?? "none") !== pr.review
    || !Array.isArray(pr.labels) || !isDeepStrictEqual(listed.labels ?? [], pr.labels)) return;
  return planInspection({ host, request, surface, receiver }, seen.value, { query, policy, recordHead, pr, tree, node });
}

function planInspection({ host, request, surface, receiver }: {
  host: PrHost; request: PrRequest; surface: PrSurface; receiver?: SessionRef;
}, seen: PrObservation, { query, policy, recordHead, pr, tree, node }: {
  tree: ManagedTarget; node: SpecNode;
  query: HeldPrQuery; policy: NonNullable<ReturnType<typeof prPolicy>>; recordHead: string | null; pr: Pr;
}) {
  const { routing, plans, worktrees, snapshot } = seen;
  const { branch, spec, group, number, head, published } = query;
  const { path: cwd, base } = tree;
  const installation = selectInstallation(routing, request.host);
  if (!installation.ok) return;
  const installed = host.pair.find(item => item.source.runtime === installation.value.source.runtime);
  const checked = installed && inspectLaunchInstallation(installed);
  if (!checked?.ok || !isDeepStrictEqual(checked.value, installation.value)) return;
  const identity = { mode: "babysit" as const, spec, phase: group, group, prNumber: number,
    branch, cwd, commit: head, installation: checked.value };
  const clean = currentCheckout(host.snapshot.cwd, { ...identity, hold: request.hold }, surface.runner);
  const launch: LaunchEvidence = { installation: installation.value, checkout: specLayout(query.checkout, plans.joined(spec)?.spec.specBranch),
    published: specLayout(published, plans.joined(spec)?.spec.specBranch), worktrees, clean,
    placement: { kind: "found", path: cwd, branch },
    snapshot: receiver ? { ...snapshot, sessions: snapshot.sessions.filter(s => !sameSession(s.ref, receiver)) } : snapshot };
  const choice = { mode: "babysit", session: routing.session, spec, group, number, head, cwd, hold: request.hold,
    owner: ownerOf(node.meta), host: request.host } as const;
  const board = receiver ? buildRuntimeBoard({ ...seen, snapshot: launch.snapshot }, new Date(), routing.board.me, routing.session)
    : routing.board;
  const evidence = { ...routing, board, node, pr, projectShip: policy.ship };
  const plan = planInteractivePr(choice, { ...evidence, launch });
  if (!plan.ok || !isDeepStrictEqual(plan.value.assignment, tree)) return;
  const ref = "refs/heads/" + branch;
  const remote = gitAt(cwd, surface.runner).run(["ls-remote", "--refs", "origin", ref], { timeoutMs: 5_000 });
  if (remote.code || remote.stderr || remote.stdout !== head + "\t" + ref + "\n") return;
  // The approval hashes the exact target bytes later persisted by the managed launch.
  const planned = interactiveTarget(plan.value.request, { ...launch, installation: checked.value, babysit: plan.value });
  if (!planned.ok || planned.value.mode !== "babysit") return;
  const target = planned.value;
  const pin = { choice, pr, base, recordHead, target, policy };
  const observed = { ...seen, babysit: { node, pr, launch, projectShip: policy.ship }, approvedPr: { choice, evidence } };
  return { query, pin, observed, input: plan.value.request, assignment: tree };
}
