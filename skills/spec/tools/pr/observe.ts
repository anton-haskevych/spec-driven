import { isRecord, stringField } from "../core/frontmatter";
import { firstLine } from "../core/git";
import { parseJson } from "../core/json";
import type { AsyncRunner } from "../core/run";
import type { PrRow } from "./checks/rollup";
import { GH_TIMEOUT_MS } from "./gh-lists";
import { pullAnswer, type PullAnswer } from "./pull-answers";

// A row of the board's list plus the repository that answered. CI isn't asked: `pr wait` reads it.
export type PrReading = Omit<PrRow, "checks"> & { repository: string };

// `missing`: GitHub says there is no such PR. `unknown`: nobody could say, so it decides nothing.
export type PrObservation = { kind: "read"; pr: PrReading; answer: PullAnswer } | { kind: "missing" } | { kind: "unknown"; reason: string };

const FIELDS = "number state isDraft url headRefName headRefOid baseRefName isCrossRepository mergedAt closedAt mergeCommit{oid} reviewDecision labels(first:100){nodes{name}} latestReviews(first:100){nodes{id state submittedAt}}";
// gh fills the two placeholders from the checkout.
const REPOSITORY = ["-F", "owner={owner}", "-F", "name={repo}"];

const aliasOf = (number: number) => `pr${number}`;

// Reads every number in one request and writes nothing.
export async function observePrs(runner: AsyncRunner, cwd: string, numbers: readonly number[]): Promise<Map<number, PrObservation>> {
  const asked = [...new Set(numbers)];
  if (asked.length === 0) return new Map();
  const pulls = asked.map((number) => `${aliasOf(number)}:pullRequest(number:${number}){${FIELDS}}`).join(" ");
  const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){nameWithOwner ${pulls}}}`;
  const result = await runner.run(["gh", "api", "graphql", ...REPOSITORY, "-f", `query=${query}`], { cwd, timeoutMs: GH_TIMEOUT_MS, boundOutput: true });
  // One number that doesn't exist makes gh fail although the others were answered.
  const answer = parseJson(result.stdout);
  const failure = firstLine(result.stderr) || "gh gave no usable answer";
  return new Map(asked.map((number) => [number, observationOf(answer, number, failure)]));
}

function observationOf(answer: unknown, number: number, failure: string): PrObservation {
  const data = isRecord(answer) && isRecord(answer.data) ? answer.data : undefined;
  const repository = isRecord(data?.repository) ? data.repository : undefined;
  const name = repository && stringField(repository, "nameWithOwner");
  const pull = repository?.[aliasOf(number)];
  if (name && isRecord(pull)) {
    const answer = pullAnswer(asGhJson(pull));
    return answer?.row.number === number ? { kind: "read", pr: { ...answer.row, repository: name }, answer } : { kind: "unknown", reason: `GitHub's answer for #${number} is incomplete` };
  }
  const error = errorsOf(answer).find(({ path }) => Array.isArray(path) && path[1] === aliasOf(number));
  if (name && error?.type === "NOT_FOUND") return { kind: "missing" };
  return { kind: "unknown", reason: (error && stringField(error, "message")) ?? failure };
}

function errorsOf(answer: unknown) {
  return isRecord(answer) && Array.isArray(answer.errors) ? answer.errors.filter(isRecord) : [];
}

// GraphQL wraps lists in `nodes`. `gh pr list --json` doesn't, and the board maps that shape.
function asGhJson(pull: Record<string, unknown>) {
  const nodes = (value: unknown) => (isRecord(value) ? value.nodes : undefined);
  return { ...pull, labels: nodes(pull.labels), latestReviews: nodes(pull.latestReviews) };
}
