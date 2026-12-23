import { parseArgs } from "node:util";
import { fullCommit } from "../../core/commit";
import { gitAt, runnerName, type Git } from "../../core/git";
import { NETWORK } from "../../core/remote-push";
import { isoTimestamp } from "../../core/schedule";
import { SPEC_NAME } from "../../core/spec-folders";
import { runFileStore, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { readReleaseSituation } from "../../crew/read-release-situation";
import { parseRunFile } from "../../crew/run-state";
import { deliveryBranch } from "../../plan/docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { askRelease, attributeCommits, endRelease } from "../../plan/ops/release";
import { recordPr } from "../../plan/pr-sync-send";
import { readRelease } from "../../plan/release-request";
import { recordWorld } from "../../plan/record-send";
import { upgradeIfBehind } from "../../plan/upgrade-send";
import { writeRelease } from "../../plan/write-release";
import { advanceRelease, type Advance } from "./advance-release";
import { changed, controllerProblem, withControl } from "../../crew/controller";
import { releasingIn } from "./releasing-crew";
import { workerHosts } from "./worker-hosts";

export const CREW_RELEASE_USAGE = "crew release --spec <spec> --controller <current> [--stop | --attribute <commit | from..to> --by <phase | pr>]";

// Ships what is finished, on the user's word. Asking again reports where the first request stands.
export async function crewRelease(root: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerHosts)): Promise<string> {
  const request = parseRelease(args);
  if (!request?.controller) return `usage: ${CREW_RELEASE_USAGE}`;
  const { spec } = request;
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const text = store.value.read();
  if (!text || controllerProblem(text, deps, request.controller) || parseRunFile(text).spec !== spec) return changed;
  const { state } = parseRunFile(text);
  if (state !== "running" && !request.stop) return `crew release: this run is ${state}, so nothing would move. Next: crew resume, then ask again`;
  const at = { root, spec, crew: () => releasingIn(store.value), deps };
  return withControl(store.value, text, changed, () => releaseAsAsked(at, request));
}

export const releaseAsAsked = (at: Advance, { stop: stops, attribute: given }: Omit<ReleaseAsked, "spec">): Promise<string> => stops ? stop(at) : given ? attribute(at, given) : ask(at);

async function ask(at: Advance): Promise<string> {
  const { root, spec, deps } = at;
  const git = gitAt(root, deps.runner);
  const { release, plan, docs } = readRelease(root, git, {}, spec);
  if (release === "unread") return "crew release: origin didn't answer. Nothing was asked for";
  if (!plan) return `crew release: ${spec} is not on the board`;
  const open = docs.find(({ group, number, state }) => group === DEFAULT_PR_GROUP && number !== undefined && !["merged", "closed"].includes(state));
  if (!release && open) return `Release of ${spec} · PR #${open.number} already covers its shared branch. Nothing new was asked for`;
  if (!release) {
    const who = runnerName(git);
    if (!who.ok) return `crew release: ${who.reason}`;
    const upgraded = await upgradeIfBehind(recordWorld(root, deps), root, plan, deps.runner);
    const problem = await writeRelease(root, deps, askRelease(spec, { id: crypto.randomUUID(), askedBy: who.value, askedAt: isoTimestamp(deps.now()) }));
    if (problem) return [...upgraded, `crew release: ${problem}. Nothing was asked for`].join("\n");
  }
  return report(at);
}

async function report(at: Advance): Promise<string> {
  const { done, forYou } = await advanceRelease(at);
  return [...done, ...forYou].join("\n") || `Release of ${at.spec} · asked for. The next crew tick goes on with it`;
}

// Drops the request, or carries on without a PR that was closed. Never while a PR could still appear or is open.
async function stop({ root, spec, crew, deps }: Advance): Promise<string> {
  const refused = (reason: string) => `crew release: ${reason}. The request stays`;
  const read = await readReleaseSituation(root, spec, deps, { sentFor: crew().sentFor, stuck: new Map() });
  if (!read.ok) return refused(read.reason);
  if (!read.value) return `Release of ${spec} · there is no request`;
  const { plan, observed, situation: { release, pr, sitter } } = read.value;
  if (pr.kind === "unknown") return refused(`GitHub hasn't said whether there is a PR (${pr.reason})`);
  if (pr.kind === "read" && pr.state === "merged") return refused(`PR #${pr.number} merged. The next crew tick goes on with the next branch`);
  if (pr.kind === "read" && pr.state === "open" && release.sealed) return refused(`PR #${pr.number} is open. Close it on GitHub first if nobody wants it`);
  if (sitter && pr.kind === "none") return refused("the PR's worker is at work and may be opening it. Hand it off first");
  if (pr.kind === "read" && observed) await recordPr(root, plan, observed, "crew release", deps);
  const closed = pr.kind === "read" && pr.state === "closed" ? pr.number : undefined;
  const problem = await writeRelease(root, deps, endRelease(spec, release.id, closed));
  if (problem) return refused(problem);
  return `Release of ${spec} · ${closed ? `goes on without PR #${closed}. The branch and its fixes stay, and the next release opens a new PR` : "the request is dropped. No PR was opened"}. The next crew tick starts what is ready`;
}

async function attribute(at: Advance, { commits, by }: { commits: string; by: string }): Promise<string> {
  const { root, spec, deps } = at;
  const git = gitAt(root, deps.runner);
  const { plan } = readRelease(root, git, {}, spec);
  const cut = plan?.spec.specBranch;
  if (!cut) return `crew release: ${spec} has no shared branch`;
  const listed = commitsOn(git, deliveryBranch(spec, cut), commits);
  if (typeof listed === "string") return `crew release: ${listed}`;
  const problem = await writeRelease(root, deps, attributeCommits(spec, cut.cutFrom, listed, by.toLowerCase() === "pr" ? "sitter" : { phase: by }));
  if (problem) return `crew release: ${problem}`;
  return [`Release of ${spec} · ${listed.length} commit${listed.length === 1 ? " belongs" : "s belong"} to ${by.toLowerCase() === "pr" ? "its PR" : `phase ${by}`}`, await report(at)].join("\n");
}

// Full ids, all of them on the branch as origin has it. A range follows the branch's own line.
function commitsOn(git: Git, branch: string, named: string): string[] | string {
  const fetched = git.out(["fetch", "-q", "--no-tags", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], NETWORK);
  if (!fetched.ok) return `can't read ${branch} (${fetched.reason})`;
  const listed = git.out(named.includes("..") ? ["rev-list", "--first-parent", named] : ["rev-parse", "--verify", "-q", `${named}^{commit}`]);
  const commits = listed.ok ? listed.value.split("\n").filter(Boolean) : [];
  const stray = commits.find((commit) => !fullCommit(commit) || git.run(["merge-base", "--is-ancestor", commit, `refs/remotes/origin/${branch}`]).code !== 0);
  return commits.length === 0 || stray ? `${stray ?? named} is not on ${branch}` : commits;
}

export interface ReleaseAsked {
  spec: string;
  // What an overseer was known by before the hub.
  controller?: string;
  stop: boolean;
  attribute?: { commits: string; by: string };
}

const COMMITS = /^[0-9a-f]{7,64}(\.\.[0-9a-f]{7,64})?$/;

export function parseRelease(args: readonly string[]): ReleaseAsked | undefined {
  try {
    const { values } = parseArgs({ args: [...args], strict: true, options: { spec: { type: "string" }, controller: { type: "string" }, stop: { type: "boolean" }, attribute: { type: "string" }, by: { type: "string" } } });
    const { spec, controller, stop: stops = false, attribute: commits, by } = values;
    if (!spec || !SPEC_NAME.test(spec) || (commits === undefined) !== (by === undefined) || (stops && commits)) return undefined;
    if (commits !== undefined && !COMMITS.test(commits)) return undefined;
    return { spec, ...(controller && { controller }), stop: stops, ...(commits && by && { attribute: { commits, by } }) };
  } catch {
    return undefined;
  }
}
