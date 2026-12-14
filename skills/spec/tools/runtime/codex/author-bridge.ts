import { realpathSync, statSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, stateDir, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { checkoutPath, terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { SETTINGS_FILE } from "../../playbook/settings";
import { verifiedIndexForRemoval } from "../../trees/uncommitted";
import type { ClaudeFindingsCheck } from "../claude/review-findings";
import { sameSession } from "../identity";
import { verifyPilotWorkspace } from "../pilot-workspace";
import { writerFloorRefusal } from "../writer-protection";
import { codexSession, nativeRoot, PAGE_SIZE } from "./decode";
import { codexIdentity, verifyCodexSession } from "./entry";
import { readEntry } from "./managed-entry-intent";
import { presentation } from "./planning-presentation";
import { readPlanningDecisions, type PlanningPrompt } from "./planning-decisions";
import { matchesPlanningStep, type PlanningScope } from "./planning-evidence";
import {
  inspectPlanningPublication, preparePlanningPublication, publicationApproval, publicationReceipt, publicationReceipts, sendPlanningPublication,
  type PlanningAuthority, type PreparedPlan, type PublicationDeps,
} from "./planning-publication";
import { checkPriorReceipts } from "./planning-decisions-native";
import { localRunner } from "./planning-publication-git";
import { verifyPlanningTransition, type PlanningDeps, type PlanningTransition } from "./planning-transition";

export type AuthorDeps = Omit<PlanningDeps, "readUserDecisions">;
export type AuthorRequest = { transition: PlanningTransition } & (
  | { action: "verify" | "prepare"; prompts: readonly PlanningPrompt[] }
  | { action: "publish" | "resume"; prompts?: readonly PlanningPrompt[] }
  | { action: "reconcile"; prompts?: never; verify(plan: PreparedPlan): Promise<boolean> }
);

const changed = { ok: false, reason: "Planning author or project changed. Preserve the approved plan and both checkouts." } as const;
const uncertain = { ok: false, reason: "Cannot confirm the saved publication. Preserve the receipt and reconcile origin without resending." } as const;

async function endpointFor(scope: PlanningScope, deps: AuthorDeps) {
  const own = codexIdentity(scope.revision, deps);
  if (!own.ok || !sameSession(own.value, scope.author) || deps.assets.root !== scope.root) return;
  const result = await verifyCodexSession(scope.cwd, own.value, deps);
  if (!result.ok) return;
  const active = result.value.snapshot.sessions.filter(s => sameSession(s.ref, scope.author));
  const [root] = active;
  if (active.length === 1 && root && root.status === "busy" && !root.parent && !root.attention) return result.value.endpoint;
}

export async function bindPlanningAuthor(input: PlanningTransition, expected: readonly PlanningPrompt[], host: AuthorDeps) {
  const { revision, spec, cwd, legacyProjectDir: original, step } = input;
  const own = codexIdentity(revision, host);
  if (!own.ok || !SPEC_NAME.test(spec) || !fullCommit(input.head)) return changed;
  const scope: PlanningScope = { author: own.value, root: host.assets.root, cwd, original, spec, revision };
  const prompts = structuredClone(expected);
  const endpoint = await endpointFor(scope, host);
  if (!endpoint) return changed;
  const deps: PlanningDeps = {
    ...host, runner: localRunner(host.runner),
    connectAuthor: async path => path === endpoint ? host.connectAuthor(path) : changed,
    async readUserDecisions() {
      if (await endpointFor(scope, host) !== endpoint) return changed;
      const rpc = await host.connectAuthor(endpoint);
      if (!rpc.ok) return rpc;
      try {
        const read = await readPlanningDecisions(rpc.value, scope, prompts);
        return read.ok && matchesPlanningStep(read.value, scope, step) ? read : changed;
      } finally { rpc.value.close(); }
    },
  };
  return { ok: true, value: { scope, endpoint, deps } } as const;
}

export function projectAt(scope: PlanningScope, runner: Runner, endpoint: string): Result<PlanningAuthority> {
  const { cwd, original } = scope;
  const pins = [endpoint];
  for (const path of [cwd, original]) {
    const git = gitAt(path, runner);
    const common = gitCommonDir(git);
    const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
    if (!common.ok || !branch.ok || writerFloorRefusal(stateDirIn(common.value)) || realpathSync(path) !== path) return changed;
    const dir = statSync(common.value, { bigint: true });
    pins.push(realpathSync(common.value), String(dir.dev), String(dir.ino), branch.value);
  }
  const git = gitAt(original, runner);
  const originKey = claimOriginKey(git);
  const url = git.out(["remote", "get-url", "origin"]);
  const tip = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!originKey.ok || !originKey.value || !url.ok || !checkoutPath(url.value) || !tip.ok || !fullCommit(tip.value)) return changed;
  const origin = realpathSync(url.value);
  const branch = gitAt(origin, runner).out(["symbolic-ref", "--short", "HEAD"]);
  if (!branch.ok) return changed;
  const generation = Bun.CryptoHasher.hash("sha256", JSON.stringify(pins), "hex");
  return { ok: true, value: { scope, generation, origin, originKey: originKey.value, defaultBranch: branch.value, main: tip.value } };
}

async function publicationTurn(scope: PlanningScope, endpoint: string, deps: PlanningDeps, prior?: { turn: string; plan: PreparedPlan }) {
  const connection = await deps.connectAuthor(endpoint);
  if (!connection.ok) return;
  const rpc = connection.value;
  const threadId = scope.author.id;
  try {
    const read = await rpc.request("thread/read", { threadId, includeTurns: false });
    const thread = read.ok && isRecord(read.value) && read.value.thread;
    if (!isRecord(thread) || !nativeRoot(thread)) return;
    const session = codexSession({ thread }, threadId, { runtime: "codex", key: scope.author.source.key }, deps.now());
    if (!session.ok || session.value.cwd !== scope.cwd || session.value.status !== "busy" || session.value.attention) return;
    if (prior) {
      await checkPriorReceipts(rpc, scope, publicationReceipts(prior.plan, prior.turn));
      return prior.turn;
    }
    const page = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit: PAGE_SIZE });
    if (!page.ok || !isRecord(page.value) || !Array.isArray(page.value.data) || page.value.data.length > PAGE_SIZE) return;
    const [turn] = page.value.data;
    if (isRecord(turn) && turn.status === "inProgress" && typeof turn.id === "string" && terminalWord(turn.id)) return turn.id;
  } finally { rpc.close(); }
}

function savedPlan(value: unknown, scope: PlanningScope, head: string): value is PreparedPlan {
  if (!isRecord(value) || !isRecord(value.project) || !isDeepStrictEqual(value.project.scope, scope)
    || !isRecord(value.evidence) || !isDeepStrictEqual(value.evidence.scope, scope) || !Array.isArray(value.evidence.decisions)
    || value.head !== head || typeof value.publish !== "string" || !fullCommit(value.publish)
    || typeof value.nonce !== "string" || !Array.isArray(value.files) || !value.files.every(file => typeof file === "string")) return false;
  const { generation, origin, originKey, defaultBranch, main } = value.project;
  if (![generation, origin, originKey, defaultBranch, main].every(v => typeof v === "string" && terminalWord(v))) return false;
  const decisions = value.evidence.decisions;
  return matchesPlanningStep({ scope, decisions }, scope, "invite-review") && decisions.at(-1)?.subject === head;
}

function snapshotFile(file: string, digest: string) {
  return file + "." + digest + ".plan";
}

export function unchangedCheckout(scope: PlanningScope, head: string, runner: Runner) {
  const pilot = gitAt(scope.cwd, runner).out(["rev-parse", "--verify", "HEAD"]);
  if (!pilot.ok || pilot.value !== head) return false;
  return [scope.cwd, scope.original].every(path => {
    const git = gitAt(path, runner);
    const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored",
      "--", SETTINGS_FILE, "docs/specs/" + scope.spec]);
    return !status.code && !status.stderr && !status.stdout && verifiedIndexForRemoval(git);
  });
}

export function savedSnapshot(file: string, scope: PlanningScope, head: string) {
  const receipt = readEntry(file) ?? "";
  const prepared = /^prepared ([a-f0-9]{64})$/.exec(receipt)?.[1];
  const saved = parseJson(receipt);
  const digest = prepared ?? (isRecord(saved) && saved.digest);
  if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return;
  const snapshot = snapshotFile(file, digest);
  const text = readEntry(snapshot);
  if (!text || Bun.CryptoHasher.hash("sha256", text, "hex") !== digest) return;
  const plan = parseJson(text);
  if (!savedPlan(plan, scope, head)) return;
  return { prepared, saved, plan, receipt, snapshot, text };
}

function authorSnapshot(file: string, scope: PlanningScope, head: string, port: PublicationDeps) {
  const source = savedSnapshot(file, scope, head);
  if (!source) return;
  const { prepared, saved, plan, receipt, snapshot, text } = source;
  const pinned: PublicationDeps = { ...port, verifyProject: () => readEntry(snapshot) === text ? port.verifyProject() : uncertain };
  return { prepared, saved, plan, pinned, receipt };
}

// A private review can only consume the exact completed send. Reconciliation
// of an interrupted send remains the author's separate resume operation.
export async function publishedAuthorPlan(transition: PlanningTransition, host: AuthorDeps,
  local?: ClaudeFindingsCheck["local"]) {
  if (transition.step !== "invite-review") return;
  const bound = await bindPlanningAuthor(transition, [], host);
  if (!bound.ok) return;
  const { scope, endpoint, deps } = bound.value;
  const { cwd, original, spec } = scope;
  const workspace = verifyPilotWorkspace(cwd, original, deps.runner);
  if (!workspace.ok || workspace.value !== cwd) return;
  const file = stateDir(gitAt(cwd, deps.runner), "planning-publication-" + spec + ".json");
  if (!file.ok) return;
  const snapshot = authorSnapshot(file.value, scope, transition.head,
    { ...deps, verifyProject: () => projectAt(scope, deps.runner, endpoint) });
  if (!snapshot) return;
  const { saved, plan, pinned, receipt } = snapshot;
  if (!isRecord(saved) || saved.state !== "published" || typeof saved.turn !== "string" || !terminalWord(saved.turn)
    || !unchangedCheckout(scope, transition.head, deps.runner)
    || !inspectPlanningPublication(plan, saved.turn, pinned, local).ok
    || readEntry(file.value) !== receipt) return;
  return { plan, publicationTurn: saved.turn, receipt, endpoint, deps };
}

export async function runAuthorBridge(input: AuthorRequest, host: AuthorDeps): Promise<Result<string>> {
  try {
    const { action, transition, prompts } = structuredClone({ action: input.action, transition: input.transition, prompts: input.prompts });
    const verify = input.action === "reconcile" ? input.verify : undefined;
    const bound = await bindPlanningAuthor(transition, prompts ?? [], host);
    if (!bound.ok) return bound;
    const { scope, endpoint, deps } = bound.value;
    if (action === "verify") return await verifyPlanningTransition(transition, deps);
    if (transition.step !== "invite-review") return changed;
    const workspace = verifyPilotWorkspace(scope.cwd, scope.original, deps.runner);
    if (!workspace.ok || workspace.value !== scope.cwd) return changed;
    const file = stateDir(gitAt(scope.cwd, deps.runner), "planning-publication-" + scope.spec + ".json");
    if (!file.ok) return file;
    const port: PublicationDeps = { ...deps, verifyProject: () => projectAt(scope, deps.runner, endpoint) };
    if (action === "prepare") {
      const result = await preparePlanningPublication(transition, port);
      if (!result.ok) return result;
      const plan = result.value;
      const text = JSON.stringify(plan);
      const digest = Bun.CryptoHasher.hash("sha256", text, "hex");
      if (readEntry(file.value) !== "prepared " + digest
        || !createExclusive(snapshotFile(file.value, digest), text, crypto.randomUUID())) return uncertain;
      if (presentation(scope, plan.evidence.decisions.at(-1)!))
        return sendPlanningPublication(plan, plan.evidence.decisions.at(-1)!.turn, port);
      return { ok: true, value: publicationApproval(plan).question };
    }
    if (action !== "publish" && action !== "resume" && action !== "reconcile") return changed;
    const snapshot = authorSnapshot(file.value, scope, transition.head, port);
    if (!snapshot) return uncertain;
    const { prepared, saved, plan, pinned } = snapshot;
    if (prompts && !isDeepStrictEqual(prompts, plan.evidence.decisions.map(({ userText, ...prompt }) => prompt))) return changed;
    if (prepared) {
      if (action !== "publish") return changed;
      const turn = await publicationTurn(scope, endpoint, deps);
      if (!turn) return changed;
      return await sendPlanningPublication(plan, turn, pinned);
    }
    if (!isRecord(saved) || typeof saved.turn !== "string" || !terminalWord(saved.turn)) return uncertain;
    const prior = { turn: saved.turn, plan };
    const turn = await publicationTurn(scope, endpoint, deps, prior);
    if (!turn || await endpointFor(scope, host) !== endpoint || !unchangedCheckout(scope, transition.head, deps.runner)) return uncertain;
    if (action === "reconcile" && (!plan.author || !verify || !await verify(structuredClone(plan)))) return uncertain;
    const result = inspectPlanningPublication(plan, turn, pinned);
    if (result.ok && action === "reconcile" && saved.state === "pending"
      && !changeIfUnchanged(file.value, snapshot.receipt, publicationReceipt(plan, turn, "published"))) return uncertain;
    return result;
  } catch { return uncertain; }
}
