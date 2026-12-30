import { originTip } from "../core/local-commits";
import { dirname } from "node:path";
import { readHolder } from "./read-holder";
import type { JoinedPlan } from "../plan/state-source";
import { phaseActivity, type PhaseActivity } from "../board/activity";
import { joinedActivity } from "../board/joined-activity";
import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import type { SpecState } from "../core/spec-state";
import { documentsAt } from "../mainline/main-documents";
import { prDocsFolder } from "../plan/kinds";
import { planWriteProblem, readPlansAt, sourceProblem, type PlanSource } from "../plan/read-plans";
import { specLayout, type SpecLayout } from "../pr/groups";
import { loadLiveSessions } from "../sessions/live";
import { mayMissSessions, ownSessionId } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import { canonicalPath, loadWorkspaces, type Workspace } from "../workspaces/list";
import { knownFolders } from "../workspaces/folder-store";
import { scanListedWorkspaces } from "../workspaces/scan";
import { workspaceStates } from "../workspaces/views";
import type { Hub } from "../hub/open";
import { cloneHere } from "../workspaces/clone-hub";
import { gitRemotePort, type RemotePort } from "./remote";
import type { Holder } from "./holder";
import { claimOfRow, type ClaimRow } from "./claim-row";
import { claimsOf } from "./claim-store";
import { isHere } from "./on-this-computer";
import type { ClaimContext } from "./rules";
import type { Claim } from "./claim";

interface Readers {
  runner: Runner;
  asyncRunner: AsyncRunner;
  claudeHome: string;
  env: Env;
  host: string;
  now: Date;
}

interface ClaimInputs {
  selected?: JoinedPlan;
  fileBase?: { branch: string; tip: string };
  baseStates: Map<string, SpecState>;
  activity: ReadonlyMap<string, PhaseActivity>;
  ownState?: SpecState;
  layout?: SpecLayout;
}

export interface ClaimWorld extends Omit<ClaimInputs, "baseStates"> {
  git: Git;
  hub: Hub;
  project: string;
  // Every claim of the project, and those whose sessions this computer can judge.
  claims: ClaimRow[];
  previous: Claim[];
  context: ClaimContext;
  currentPath: string;
  branch?: string;
  remote?: RemotePort;
  holder: Holder;
  now: Date;
}

type Request = { action: string; spec?: string };

export async function loadClaimWorld(projectDir: string, hub: Hub, deps: Readers, request: Request): Promise<Result<ClaimWorld>> {
  const git = gitAt(projectDir, deps.runner);
  const here = cloneHere(git);
  if (!here.ok) return here;
  const { project } = here.value;
  const trees = loadWorkspaces(git);
  if (!trees.ok) return trees;
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const currentPath = canonicalPath(root.ok ? root.value : projectDir);
  const claims = claimsOf(hub, project);
  if (!claims.ok) return claims;
  const previous = claims.value.filter((claim) => isHere(claim, deps.host)).map(claimOfRow);
  const inputs = await claimInputs({ projectDir, git, currentPath, previous, trees: trees.value }, deps, request);
  if (!inputs.ok) return inputs;
  const { baseStates, ...view } = inputs.value;
  const sessions = loadLiveSessions(deps.claudeHome, psProcStarts(deps.runner), ownSessionId(deps.env));
  return { ok: true, value: {
    ...view, git, hub, project, claims: claims.value, previous, currentPath,
    context: { sessions, unlistedMayRun: mayMissSessions(ownSessionId(deps.env)), worktrees: new Set(trees.value.map(t => t.path)), baseStates },
    branch: trees.value.find(t => t.path === currentPath)?.branch,
    remote: gitRemotePort(git), holder: readHolder(git, deps.host), now: deps.now,
  } };
}

interface Checkout {
  projectDir: string;
  git: Git;
  currentPath: string;
  previous: Claim[];
  trees: Workspace[];
}

async function claimInputs(checkout: Checkout, deps: Readers, { action, spec }: Request): Promise<Result<ClaimInputs>> {
  const { projectDir, git, currentPath, previous, trees } = checkout;
  const baseStates = new Map<string, SpecState>();
  const empty = { ok: true as const, value: { baseStates, activity: new Map<string, PhaseActivity>() } };
  if (action === "release" || (!spec && !previous.length)) return empty;
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return { ok: false, reason: "no default branch (origin/HEAD is unset and gh did not answer)" };
  const tip = originTip(git, branch);
  if (!tip.ok || !tip.value) return { ok: false, reason: `no origin/${branch} ref` };
  const base = documentsAt(git, tip.value);
  if (!base.ok) return base;
  const plans = readPlansAt(projectDir, deps, deps.now);
  if (spec) {
    const problem = sourceProblem(base.value, plans, spec)
      ?? (!plans.isJoined(spec) && planWriteProblem(projectDir, plans, spec));
    if (problem) return { ok: false, reason: problem };
  }
  const names = new Set(spec ? [spec] : previous.map(c => c.spec));
  for (const folder of base.value.specs()) {
    if (names.has(folder.name) && !baseStates.has(folder.name)) baseStates.set(folder.name, plans.state(folder));
  }
  if (!spec) return empty;
  const state = baseStates.get(spec);
  const layout = state && specLayout(state, plans.fields(spec)?.specBranch);
  const joined = plans.joined(spec);
  if (joined) {
    if (!state) return { ok: false, reason: "missing base spec for " + spec };
    const prs = checkedPrs(plans, spec);
    if (!prs.ok) return prs;
    return { ok: true, value: { baseStates, layout, selected: plans.published?.joined(spec) ?? joined, activity: joinedActivity([joined], trees, () => prs.value, branch) } };
  }
  const scan = await scanListedWorkspaces(deps.asyncRunner, tip.value, new Set(), trees, { names: [spec], known: knownFolders(git), roots: base.value.named(spec).map(({ path }) => dirname(path)) });
  if (!scan.ok) return scan;
  const issue = scan.value.incomplete[0];
  if (issue) return { ok: false, reason: `cannot verify ${spec} in ${issue.workspace.path}: ${issue.reason}` };
  const views = workspaceStates(scan.value.scans, name => name === spec);
  const ownState = views.find(view => view.path === currentPath)?.states.get(spec);
  return { ok: true, value: { baseStates, layout, ownState, fileBase: { branch, tip: tip.value }, activity: phaseActivity(baseStates, views) } };
}

function checkedPrs(plans: PlanSource, spec: string) {
  const docs = plans.prs(spec);
  if (docs && plans.record.kind === "read") {
    const paths = plans.record.view.paths().filter(path => path.startsWith(prDocsFolder(spec)));
    if (paths.length !== docs.length) return { ok: false as const, reason: "unreadable PR group for " + spec };
  }
  return { ok: true as const, value: docs };
}
