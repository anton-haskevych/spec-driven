import { isDeepStrictEqual } from "node:util";
import { isPrGroup } from "../claims/pr-claim";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { AsyncRunner } from "../core/run";
import { prBranch } from "../plan/docs/pr-doc";
import { HOLD_LABEL } from "../pr/actions/hold";
import { toPrView } from "../pr/gh-records";
import { resolvePhaseRef } from "../ready/refs";
import type { HeldPrQuery, HeldPrReader } from "./interactive-hold";
import { terminalWord } from "./request";
import { SPEC_NAME } from "./title";

const unavailable = { ok: false, reason: "Cannot verify the repository, held PR, exact review head and deployment prerequisites." } as const;
const query = `query HeldPullRequest($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id nameWithOwner url defaultBranchRef { name target { oid } }
    pullRequest(number: $number) {
      number url state isDraft isCrossRepository mergeable mergeStateStatus reviewDecision
      headRefName headRefOid headRepository { id } headRef { target { oid } }
      baseRefName baseRefOid baseRepository { id } baseRef { target { oid } }
      labels(first: 100) { totalCount pageInfo { hasNextPage } nodes { name } }
      reviewThreads(first: 100) {
        totalCount pageInfo { hasNextPage }
        nodes { id isResolved isOutdated }
      }
      latestOpinionatedReviews(first: 100) {
        totalCount pageInfo { hasNextPage }
        nodes { state author { login } commit { oid } }
      }
      commits(last: 1) {
        nodes { commit { oid statusCheckRollup {
          contexts(first: 100) {
            totalCount pageInfo { hasNextPage }
            nodes {
              __typename
              ... on CheckRun { name status conclusion startedAt completedAt detailsUrl }
              ... on StatusContext { context state targetUrl createdAt }
            }
          }
        } } }
      }
    }
  }
}`;

function requireProof(condition: unknown): asserts condition {
  if (!condition) throw Error(unavailable.reason);
}

const text = (value: unknown): value is string => typeof value === "string" && terminalWord(value) && value.trim() === value;
const oid = (value: string) => /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value);

export function githubRepository(origin: string) {
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]+?)(?:\.git)?$/i.exec(origin);
  const owner = match?.[1], name = match?.[2];
  if (!owner || !name || owner.endsWith("-") || name.length > 100 || name === "." || name === ".."
    || name.startsWith("-") || name.toLowerCase().endsWith(".git")) return;
  return { owner, name };
}

function page(value: unknown) {
  requireProof(isRecord(value) && isRecord(value.pageInfo) && value.pageInfo.hasNextPage === false
    && Array.isArray(value.nodes) && value.nodes.length <= 100 && value.totalCount === value.nodes.length);
  return value.nodes.map((node: unknown) => {
    requireProof(isRecord(node));
    return node;
  });
}

function reviewThreads(value: unknown) {
  const nodes = page(value);
  const ids = new Set<string>();
  let unresolved = 0;
  let outdatedUnresolved = 0;
  for (const { id, isResolved, isOutdated } of nodes) {
    requireProof(text(id) && !ids.has(id) && typeof isResolved === "boolean" && typeof isOutdated === "boolean");
    ids.add(id);
    if (isResolved) continue;
    unresolved++;
    if (isOutdated) outdatedUnresolved++;
  }
  return { total: nodes.length, unresolved, outdatedUnresolved };
}

function review(pr: Record<string, unknown>, head: string, status: boolean) {
  const rows = page(pr.latestOpinionatedReviews);
  if (pr.reviewDecision === null && !rows.length) return { review: "none" } as const;
  const waiting = status && pr.reviewDecision === "REVIEW_REQUIRED";
  const changes = status && pr.reviewDecision === "CHANGES_REQUESTED";
  requireProof(waiting || ((pr.reviewDecision === "APPROVED" || changes) && rows.length));
  const authors = new Set<string>();
  let stale = false;
  let rejected = false;
  for (const row of rows) {
    requireProof((row.state === "APPROVED" || (status && row.state === "CHANGES_REQUESTED"))
      && isRecord(row.commit) && text(row.commit.oid) && oid(row.commit.oid)
      && isRecord(row.author) && text(row.author.login));
    if (row.commit.oid !== head) stale = true;
    if (row.state === "CHANGES_REQUESTED") rejected = true;
    const author = row.author.login.toLowerCase();
    requireProof(!authors.has(author));
    authors.add(author);
  }
  if (waiting) return { review: "review-required" } as const;
  if (status && stale) return { review: "unknown" } as const;
  requireProof(!stale && rejected === changes);
  return { review: changes ? "changes-requested" : "approved", reviewedHead: head } as const;
}

function checks(commits: unknown, head: string) {
  requireProof(isRecord(commits) && Array.isArray(commits.nodes) && commits.nodes.length === 1);
  const [last] = commits.nodes;
  requireProof(isRecord(last) && isRecord(last.commit) && last.commit.oid === head);
  const rollup = last.commit.statusCheckRollup;
  requireProof(isRecord(rollup));
  return page(rollup.contexts).map(row => {
    if (row.__typename === "StatusContext") {
      requireProof(text(row.context) && text(row.state) && text(row.createdAt) && Number.isFinite(Date.parse(row.createdAt))
        && ["ERROR", "EXPECTED", "FAILURE", "PENDING", "SUCCESS"].includes(row.state));
      return { ...row, detailsUrl: row.targetUrl, startedAt: row.createdAt };
    }
    requireProof(row.__typename === "CheckRun" && text(row.name) && text(row.status));
    if (row.status === "COMPLETED") {
      requireProof(text(row.conclusion) && ["ACTION_REQUIRED", "CANCELLED", "FAILURE", "NEUTRAL", "SKIPPED",
        "STARTUP_FAILURE", "SUCCESS", "TIMED_OUT"].includes(row.conclusion));
    } else {
      requireProof(row.conclusion === null && ["IN_PROGRESS", "PENDING", "QUEUED", "REQUESTED", "WAITING"].includes(row.status));
    }
    return row;
  });
}

export function requirePrDependencies({ spec, group, nodes, published, checkout, duplicates }: HeldPrQuery) {
  requireProof(published.spec.name === spec && checkout.spec.name === spec && nodes.has(spec)
    && published.hasProgress && checkout.hasProgress && !duplicates.includes(spec));
  const phases = published.phases.filter(p => p.edges.pr === group);
  const branch = checkout.phases.filter(p => p.edges.pr === group);
  requireProof(phases.length && phases.length === branch.length);
  for (const [index, phase] of phases.entries()) {
    const local = branch[index];
    const refs = phase.edges.needsDeployed;
    requireProof(Array.isArray(refs) && local?.id === phase.id && local.done && local.code && phase.code
      && local.pointer === phase.pointer && isDeepStrictEqual(local.edges.needsDeployed, refs));
    for (const ref of refs) {
      requireProof(text(ref) && !ref.endsWith("#") && ref.split("#").length <= 2
        && !duplicates.includes(ref.split("#")[0]!.trim()));
      const resolved = resolvePhaseRef(ref, published, nodes);
      requireProof(resolved.kind === "ok" && resolved.phases.length && resolved.phases.every(p => p.done && p.deployed));
    }
  }
}

function refAt(ref: unknown, head: string) {
  return isRecord(ref) && isRecord(ref.target) && ref.target.oid === head;
}

function readResponse(data: unknown, input: HeldPrQuery, repo: string, status: boolean) {
  const { number, branch, head, base, origin } = input;
  requireProof(isRecord(data) && !("errors" in data) && isRecord(data.data) && isRecord(data.data.repository));
  const github = data.data.repository;
  requireProof(text(github.id) && text(github.nameWithOwner) && github.nameWithOwner.toLowerCase() === repo.toLowerCase()
    && github.url === "https://github.com/" + github.nameWithOwner && isRecord(github.defaultBranchRef)
    && github.defaultBranchRef.name === base.branch && refAt(github.defaultBranchRef, base.head));
  const pr = github.pullRequest;
  requireProof(isRecord(pr) && pr.number === number && pr.url === github.url + "/pull/" + number
    && pr.state === "OPEN" && pr.isDraft === false && pr.isCrossRepository === false
    && isRecord(pr.headRepository) && pr.headRepository.id === github.id && isRecord(pr.baseRepository) && pr.baseRepository.id === github.id
    && pr.headRefName === branch && pr.headRefOid === head && refAt(pr.headRef, head)
    && pr.baseRefName === base.branch && pr.baseRefOid === base.head && refAt(pr.baseRef, base.head)
    && (pr.mergeable === "MERGEABLE" || pr.mergeable === "CONFLICTING")
    && text(pr.mergeStateStatus) && ["BEHIND", "BLOCKED", "CLEAN", "DIRTY", "HAS_HOOKS", "UNSTABLE"].includes(pr.mergeStateStatus));
  const labels = page(pr.labels).map(({ name }) => {
    requireProof(text(name) && (status || name.toLowerCase() !== HOLD_LABEL));
    return name;
  });
  requireProof(new Set(labels.map(name => name.toLowerCase())).size === labels.length);
  const statusCheckRollup = checks(pr.commits, head);
  const view = toPrView({ ...pr, statusCheckRollup });
  requireProof(view && (!status || view.checks.length === statusCheckRollup.length));
  return { ...view, origin, checksHead: head, baseRefOid: base.head, crossRepository: false, labels, ...review(pr, head, status),
    ...(status && { reviewThreads: reviewThreads(pr.reviewThreads) }), deployment: "clear" } as const;
}

export function githubHeldPrReader(cwd: string, runner: AsyncRunner): HeldPrReader {
  return githubReader(cwd, runner, false);
}

export function githubHeldStatusReader(cwd: string, runner: AsyncRunner) {
  return githubReader(cwd, runner, true);
}

function githubReader(cwd: string, runner: AsyncRunner, status: boolean) {
  return { async read(input, signal) {
    try {
      const pinned = structuredClone(input);
      const { origin, branch, number, base, head, spec, group } = pinned;
      const repo = githubRepository(origin);
      if (signal.aborted || !repo || !SPEC_NAME.test(spec) || !isPrGroup(group) || group.toLowerCase() === "hold"
        || branch !== prBranch(spec, group)
        || !text(base.branch) || base.branch === branch || !oid(head) || !oid(base.head) || head === base.head
        || !Number.isSafeInteger(number) || number < 1 || number > 2_147_483_647) return unavailable;
      requirePrDependencies(pinned);
      const result = await runner.run(["gh", "api", "--hostname", "github.com", "graphql", "-f", "query=" + query,
        "-f", "owner=" + repo.owner, "-f", "name=" + repo.name, "-F", "number=" + number], { cwd, timeoutMs: 4_500 });
      if (signal.aborted || result.code !== 0 || result.stderr || result.stdout.length > 2_000_000
        || !isDeepStrictEqual(input, pinned)) return unavailable;
      return { ok: true, value: readResponse(parseJson(result.stdout), pinned, repo.owner + "/" + repo.name, status) };
    } catch { return unavailable; }
  } } satisfies HeldPrReader;
}
