import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { prClaimGroup } from "../../claims/pr-claim";
import { gitAt, gitCommonDir } from "../../core/git";
import { isOffered, ownerOf } from "../../core/people";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner } from "../../core/run";
import { hasFinishedStatus } from "../../graph/nodes";
import { readSpecFields } from "../../graph/spec-fields";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { githubHeldStatusReader, githubRepository } from "../../launch/held-pr-reader";
import { heldRecord, type HeldSnapshot } from "../../launch/held-record";
import { interactiveHost } from "../../launch/interactive-request-host";
import { launchLayout } from "../../launch/published";
import type { RoutingEvidence } from "../../launch/routing";
import { baseSettings } from "../../launch/pr-policy";
import { SETTINGS_FILE } from "../../playbook/settings";
import { HOLD_LABEL } from "../../pr/actions/hold";
import { prState, summarizeChecks } from "../../pr/checks/checks";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { ownerOf as workspaceOf } from "../../workspaces/owner";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import type { RestartCatalogs } from "./installed-restart";
import { matchesDelivery } from "./interactive-receiver-history";
import { currentCheckout } from "./terminal-proof";

const pending = { ok: false, status: "pending", reason: "Cannot verify the held PR, receiver and current head. Preserve the hold." } as const;

type Receipt = NonNullable<ReturnType<typeof heldRecord>>;
export interface HeldStatusHost {
  snapshot: HeldSnapshot;
  valid(): Promise<boolean | undefined>;
  workspace(target?: { branch: string; path: string }): {
    verifyWriter(lease: VerifyLease): Result<true>;
    readBoard(): Promise<Result<RuntimeBoardInputs & { routing: RoutingEvidence }>>;
  };
}

async function readStatus(host: HeldStatusHost, receipt: Receipt, readerRunner: AsyncRunner) {
  const { target, context } = receipt;
  const { spec, group, branch, cwd, commit, prNumber } = target;
  const { base, owner, reviewedHead } = context;
  const { own } = host.snapshot;
  const workspace = host.workspace({ branch, path: cwd });
  const inputs = await workspace.readBoard();
  if (!inputs.ok) return;
  const { plans, prs, states, nodes, counts, snapshot, routing, documents, remoteDocuments } = inputs.value;
  const node = nodes.get(spec);
  const published = states.get(spec);
  const { board } = routing;
  const matches = routing.targets.filter(t => t.branch === branch || t.path === cwd);
  const [tree] = matches;
  if (matches.length !== 1 || !tree || tree.path !== cwd || tree.branch !== branch || !isDeepStrictEqual(tree.base, base)
    || !published || !node || hasFinishedStatus(node) || node.status === "paused" || node.meta.stale !== undefined
    || owner !== (ownerOf(node.meta) ?? null) || !isOffered(owner ?? undefined, board.me ?? "")
    || board.base.mode !== "fetched" || board.footer.sessions || board.footer.observation?.length
    || counts.unknownBase || counts.unreadable || prs === "local" || !prs.ok || !remoteDocuments || plans.pending
    || plans.record.kind === "newer" || (plans.record.kind === "none" && plans.record.problem)
    || (plans.record.kind === "read" && (!plans.record.live || plans.record.view.tip.kind !== "at"))) return;
  const claims = [...documents, ...remoteDocuments.map(row => row.document)];
  if (claims.some(({ claim }) => claim.branch === branch || claim.workspace === cwd || sameSession(claim.ref, own)
    || (claim.spec === spec && (prClaimGroup(claim.phase) === group
      || published.phases.some(p => p.id === claim.phase && p.edges.pr === group))))
    || inputs.value.sessionDocs.some(doc => sameSession(doc.ref, own))
    || snapshot.sessions.some(row => workspaceOf(row.cwd, inputs.value.worktreePaths) === cwd && !sameSession(row.ref, own))) return;
  const rows = prs.value.filter(row => row.state === "OPEN" && (row.branch === branch || row.number === prNumber));
  const [listed] = rows;
  const head = tree.head;
  if (!listed || rows.length !== 1 || listed.number !== prNumber || listed.branch !== branch
    || listed.draft || listed.headRefOid !== head) return;
  const checkout = launchLayout(cwd, plans, spec, { group });
  if (!checkout.ok) return;
  const fields = readSpecFields(checkout.value.state.spec.dir, plans.fields(spec));
  if ((ownerOf(fields.meta) ?? null) !== owner) return;
  const git = gitAt(cwd, systemRunner);
  const patterns = baseSettings(git, base.head)?.checks.external;
  if (!patterns || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", commit, head]).ok
    || !git.out(["--no-replace-objects", "diff", "--quiet", commit, head, "--", SETTINGS_FILE, "docs/specs/" + spec]).ok) return;
  const reader = githubHeldStatusReader(cwd, readerRunner);
  const result = await reader.read({ origin: base.url, branch, number: prNumber, spec, group, head, base,
    checkout: checkout.value.state, published, nodes, duplicates: counts.duplicates }, AbortSignal.timeout(5_000));
  if (!result.ok || !await host.valid()) return;
  const pr = result.value;
  if (!pr.reviewThreads || pr.url !== listed.url || !isDeepStrictEqual(pr.labels, listed.labels ?? [])
    || (pr.review !== "unknown" && pr.review !== (listed.review ?? "none"))) return;
  const ref = "refs/heads/" + branch;
  const advertised = git.run(["ls-remote", "--symref", "origin", "HEAD", ref], { timeoutMs: 5_000 });
  const expected = ["ref: refs/heads/" + base.branch + "\tHEAD", base.head + "\tHEAD", head + "\t" + ref];
  if (advertised.code || advertised.stderr || !isDeepStrictEqual(advertised.stdout.trimEnd().split("\n").sort(), expected.sort())
    || !currentCheckout(cwd, { ...target, commit: head }, systemRunner)) return;
  const checks = summarizeChecks(pr.checks, patterns);
  const { reviewThreads, mergeStateStatus } = pr;
  const holdLabel = pr.labels.some(name => name.toLowerCase() === HOLD_LABEL);
  const reasons: string[] = [];
  if (reviewThreads.unresolved) reasons.push(reviewThreads.unresolved === 1
    ? "One review thread remains unresolved." : reviewThreads.unresolved + " review threads remain unresolved.");
  if (holdLabel) reasons.push("The hold-for-review label is still present.");
  if (mergeStateStatus === "BLOCKED") reasons.push("GitHub reports that merging is blocked.");
  reasons.push("Hold remains in effect. No claim, repair, publication or merge authorized.");
  return { kind: "held-status", hold: true, spec, group, owner, prNumber, url: pr.url, branch,
    deliveredHead: commit, originalReviewedHead: reviewedHead, currentHead: head, advanced: head !== commit,
    review: pr.review, reviewedHead: pr.reviewedHead ?? null, state: prState(pr, checks), checks: checks.counts,
    reviewThreads, holdLabel, mergeStateStatus, external: checks.external, message: reasons.join(" ") } as const;
}

export async function verifiedHeldStatus(host: HeldStatusHost, receipt: Receipt, readerRunner = systemAsyncRunner) {
  if (!receipt.current(host)) return pending;
  const workspace = host.workspace();
  const result = await withWorkspaceLease(host.snapshot.cwd, systemRunner, async verify => {
    const current = () => receipt.current(host) && workspace.verifyWriter(verify).ok && verify().ok;
    if (!current()) return pending;
    const value = await readStatus(host, receipt, readerRunner);
    return value && current() ? { ok: true, value } : pending;
  });
  return result.ok ? result : pending;
}

export async function heldStatus(catalogs?: RestartCatalogs) {
  try {
    const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
    if (!own.ok || process.env.CODEX_HOME) return pending;
    const cwd = realpathSync(process.cwd());
    const common = gitCommonDir(gitAt(cwd, systemRunner));
    if (!common.ok) return pending;
    const receipt = heldRecord(common.value, own.value, cwd);
    if (!receipt || !githubRepository(receipt.context.base.url)) return pending;
    const { spec, group } = receipt.target;
    const host = await interactiveHost({
      history: thread => matchesDelivery(receipt.attempt, receipt.context.receiver, thread),
    }, "babysit " + spec + " " + group + " hold", catalogs);
    return host.ok ? await verifiedHeldStatus(host, receipt) : pending;
  } catch { return pending; }
}
