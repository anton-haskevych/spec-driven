import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { terminalWord } from "../../launch/request";
import { toPrView } from "../../pr/gh-records";
import type { PrEvidence } from "../../commands/managed-pr-sync";

const query = `query BoardStatus($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    id nameWithOwner url viewerPermission defaultBranchRef { name target { oid } }
    pullRequest(number: $number) {
      id number url state isDraft isCrossRepository mergeable mergeStateStatus reviewDecision
      headRefName headRefOid headRepository { id } headRef { target { oid } }
      baseRefName baseRefOid baseRepository { id } baseRef { target { oid } }
      labels(first: 100) { totalCount pageInfo { hasNextPage } nodes { name } }
      latestOpinionatedReviews(first: 100) {
        totalCount pageInfo { hasNextPage }
        nodes { state author { login } commit { oid } }
      }
      commits(last: 1) {
        nodes { commit { oid statusCheckRollup {
          contexts(first: 100) { totalCount pageInfo { hasNextPage } nodes {
            __typename
            ... on CheckRun { name status conclusion startedAt completedAt detailsUrl }
            ... on StatusContext { context state targetUrl createdAt }
          } }
        } } }
      }
    }
  }
}`;

export interface PrTarget {
  origin: string; originKey: string; number: number; branch: string; head: string; base: string; main: string;
}

const missing = { ok: false, reason: "Cannot verify the linked PR, repository, head, checks or GitHub access." } as const;
const text = (v: unknown): v is string => typeof v === "string" && terminalWord(v) && v.trim() === v;
const sha = (s: string) => /^[a-f0-9]{40}$/.test(s) && !/^0+$/.test(s);

function requireValue(value: unknown): asserts value {
  if (!value) throw Error(missing.reason);
}

function repository(target: PrTarget) {
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]+?)(?:\.git)?$/i.exec(target.origin);
  const owner = match?.[1], name = match?.[2];
  requireValue(owner && !owner.endsWith("-") && name && !name.startsWith("-") && !name.toLowerCase().endsWith(".git")
    && name !== "." && name !== ".." && name.length <= 100 && text(target.origin)
    && Bun.CryptoHasher.hash("sha256", target.origin, "hex") === target.originKey
    && sha(target.head) && sha(target.main) && target.head !== target.main && text(target.base)
    && text(target.branch) && target.base !== target.branch
    && Number.isSafeInteger(target.number) && target.number > 0 && target.number <= 2147483647);
  return { owner, name };
}

function page(value: unknown) {
  requireValue(isRecord(value) && isRecord(value.pageInfo) && value.pageInfo.hasNextPage === false
    && Array.isArray(value.nodes) && value.nodes.length <= 100 && value.nodes.length === value.totalCount);
  return value.nodes.map((node: unknown) => {
    requireValue(isRecord(node));
    return node;
  });
}

function review(pr: Record<string, unknown>, head: string) {
  const decision = pr.reviewDecision;
  const reviews = page(pr.latestOpinionatedReviews);
  if (decision === null) return "No approval verified";
  if (decision === "CHANGES_REQUESTED") return "Changes requested";
  if (decision === "REVIEW_REQUIRED") return "Review required";
  requireValue(decision === "APPROVED" && reviews.length);
  const approvers = reviews.map(row => {
    requireValue(row.state === "APPROVED" && isRecord(row.commit) && row.commit.oid === head
      && isRecord(row.author) && text(row.author.login));
    return row.author.login.toLowerCase();
  });
  requireValue(new Set(approvers).size === reviews.length);
  return "Approved on " + head;
}

function checks(value: unknown, head: string) {
  requireValue(isRecord(value) && Array.isArray(value.nodes) && value.nodes.length === 1);
  const [last] = value.nodes;
  requireValue(isRecord(last) && isRecord(last.commit) && last.commit.oid === head);
  const rollup = last.commit.statusCheckRollup;
  if (rollup === null) return [];
  requireValue(isRecord(rollup));
  return page(rollup.contexts).map(row => {
    if (row.__typename === "StatusContext") {
      requireValue(text(row.context) && text(row.state) && ["ERROR", "EXPECTED", "FAILURE", "PENDING", "SUCCESS"].includes(row.state)
        && text(row.createdAt) && Number.isFinite(Date.parse(row.createdAt)));
      return { context: row.context, state: row.state, startedAt: row.createdAt, targetUrl: row.targetUrl };
    }
    requireValue(row.__typename === "CheckRun" && text(row.name) && text(row.status));
    if (row.status === "COMPLETED") {
      requireValue(text(row.conclusion) && ["ACTION_REQUIRED", "CANCELLED", "FAILURE", "NEUTRAL", "SKIPPED",
        "STARTUP_FAILURE", "SUCCESS", "TIMED_OUT"].includes(row.conclusion));
    } else requireValue(row.conclusion === null && ["IN_PROGRESS", "PENDING", "QUEUED", "REQUESTED", "WAITING"].includes(row.status));
    return { name: row.name, status: row.status, conclusion: row.conclusion,
      startedAt: row.startedAt, completedAt: row.completedAt, detailsUrl: row.detailsUrl };
  });
}

function pointsAt(value: unknown, oid: string) {
  return isRecord(value) && isRecord(value.target) && value.target.oid === oid;
}

type Evidence = PrEvidence & { repositoryId: string; prId: string; login: string; review: string; labels: string[]; digest: string };

export function parsePrObservation(data: unknown, target: PrTarget): Result<Evidence> {
  try {
    const { owner, name } = repository(target);
    const { number, branch, head, base, main, originKey } = target;
    requireValue(isRecord(data) && !("errors" in data) && isRecord(data.data));
    const { repository: repo, viewer } = data.data;
    requireValue(isRecord(viewer) && text(viewer.login) && isRecord(repo) && text(repo.id) && text(repo.nameWithOwner)
      && repo.nameWithOwner.toLowerCase() === (owner + "/" + name).toLowerCase()
      && repo.url === "https://github.com/" + repo.nameWithOwner && text(repo.viewerPermission)
      && ["ADMIN", "MAINTAIN", "WRITE"].includes(repo.viewerPermission)
      && isRecord(repo.defaultBranchRef) && repo.defaultBranchRef.name === base && pointsAt(repo.defaultBranchRef, main));
    const pr = repo.pullRequest;
    requireValue(isRecord(pr) && text(pr.id) && pr.number === number && pr.url === repo.url + "/pull/" + number
      && pr.state === "OPEN" && typeof pr.isDraft === "boolean" && pr.isCrossRepository === false
      && isRecord(pr.headRepository) && pr.headRepository.id === repo.id && isRecord(pr.baseRepository) && pr.baseRepository.id === repo.id
      && pr.headRefName === branch && pr.headRefOid === head && pointsAt(pr.headRef, head)
      && pr.baseRefName === base && pr.baseRefOid === main && pointsAt(pr.baseRef, main)
      && text(pr.mergeable) && ["MERGEABLE", "CONFLICTING", "UNKNOWN"].includes(pr.mergeable) && text(pr.mergeStateStatus));
    const labels = page(pr.labels).map(row => { requireValue(text(row.name)); return row.name; });
    const statuses = checks(pr.commits, head);
    const view = toPrView({ ...pr, statusCheckRollup: statuses });
    requireValue(view && view.checks.length === statuses.length && !view.mergeCommit);
    return { ok: true, value: { authorization: "allowed", originKey, headOriginKey: originKey,
      view, labels, review: review(pr, head), repositoryId: repo.id, prId: pr.id, login: viewer.login,
      digest: Bun.CryptoHasher.hash("sha256", JSON.stringify(data.data), "hex") } };
  } catch { return missing; }
}

export function readPrObservation(cwd: string, target: PrTarget, runner: Runner): Result<Evidence> {
  try {
    const { owner, name } = repository(target);
    const result = runner.run(["gh", "api", "--hostname", "github.com", "graphql", "-f", "query=" + query,
      "-f", "owner=" + owner, "-f", "name=" + name, "-F", "number=" + target.number],
    { cwd, timeoutMs: 4500, env: { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
    if (result.code || result.stderr || result.stdout.length > 2_000_000) return missing;
    return parsePrObservation(parseJson(result.stdout), target);
  } catch { return missing; }
}
