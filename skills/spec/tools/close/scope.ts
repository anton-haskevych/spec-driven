import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { relative, resolve } from "node:path";
import type { Env } from "../core/env";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { loadSpecsAround } from "../mainline/load-specs";
import { NO_DEFAULT_BRANCH, defaultBranch, type Runner } from "../core/run";
import { resolveSpec, type SpecFolder } from "../core/spec-folders";
import { allowedStatuses } from "../core/taxonomy";
import { doctorContext, runDoctor } from "../doctor/run";
import { remainingWork } from "../plan/remaining";
import { phasesToShip } from "../plan/delivery-history";
import { loadSettings } from "../playbook/settings";
import { specLayout, type SpecLayout } from "../pr/groups";
import { ownSessionId } from "../sessions/own";
import { isPlacedTree } from "../trees/prune";
import { laneBranches, type LaneInfo } from "../trees/prune-rules";
import type { CloseFacts, RemoteFacts } from "./facts";
import { readClosePlan, type ClosePlan } from "./plan";
import { statusDue, workedPhases, type SessionClaims } from "./plan-facts";
import { readSessionClaims } from "./session-claims";

export interface ScopePlan {
  layout: SpecLayout;
  // Finished phases an earlier PR carried.
  shipped?: ReadonlySet<string>;
  lane?: LaneInfo;
  readBoard(): RemoteFacts["board"];
  // What the plan says about this session's work and the spec.
  readWork(): Pick<RemoteFacts, "worked" | "elsewhere" | "doctor" | "statusDue" | "followUps" | "isJoined">;
}

export interface CloseScope extends Pick<CloseFacts, "spec" | "specDir" | "also" | "branch" | "defaultBranch" | "docs"> {
  // This folder is one of those that are made for a phase and removed after it.
  isPlaced: boolean;
  plan: Result<ScopePlan>;
}

export interface ScopeRequest { spec: string; also: readonly string[] }
export interface ScopeDeps { git: Git; runner: Runner; now: Date; env: Env }

// A text says why nothing can be asked here at all.
export function closeScope(projectDir: string, request: ScopeRequest, deps: ScopeDeps): CloseScope | string {
  const { git, runner, now, env } = deps;
  const folder = resolveSpec(projectDir, request.spec);
  if (typeof folder === "string") return folder;
  const head = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!head.ok || !head.value.startsWith("refs/heads/")) return "detached HEAD — check out a branch first";
  const branch = head.value.slice("refs/heads/".length);
  const originHead = git.out(["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]);
  if (originHead.ok && !originHead.value.startsWith("refs/remotes/origin/")) return NO_DEFAULT_BRANCH;
  const main = originHead.ok ? originHead.value.slice("refs/remotes/origin/".length) : defaultBranch(projectDir, runner);
  if (!main) return NO_DEFAULT_BRANCH;
  const top = git.out(["rev-parse", "--show-toplevel"]);
  if (!top.ok) return top.reason;

  const settings = loadSettings(projectDir, runner), root = realpathSync(top.value);
  const plan = readClosePlan(git, { projectDir, spec: folder.name, fetch: settings.board.record, now });
  return {
    spec: folder.name,
    specDir: `${relative(root, realpathSync(folder.dir))}/`,
    // Not realpath: an --also path may be a deleted backlog file.
    also: request.also.map((path) => relative(root, resolve(realpathSync(projectDir), path))),
    branch,
    defaultBranch: main,
    docs: settings.docs,
    isPlaced: isPlacedTree(git, homedir(), root),
    plan: plan.ok ? { ok: true, value: scopePlan(projectDir, folder, branch, runner, plan.value, () => readSessionClaims(git, ownSessionId(env))) } : plan,
  };
}

function scopePlan(projectDir: string, folder: SpecFolder, branch: string, runner: Runner, { plans, shown, readBoard }: ClosePlan, claims: () => Result<SessionClaims>): ScopePlan {
  const joined = plans.joined(folder.name), { phases, ...state } = plans.state(folder);
  const layout = specLayout({ phases, ...state }, joined?.spec.specBranch), prs = plans.prs(folder.name);
  const waiting = new Set(phasesToShip(phases, joined, prs)), lane = laneBranches(new Map([[folder.name, layout]]), plans.prs).get(branch);
  return {
    layout, readBoard,
    shipped: new Set(phases.filter((phase) => !waiting.has(phase)).map(({ id }) => id)),
    ...(lane ? { lane } : {}),
    readWork() {
      const now = shown.state(folder), plan = shown.joined(folder.name), held = claims();
      const context = doctorContext(projectDir, shown, loadSpecsAround(projectDir, [folder.name], shown, runner));
      const checks = context.nodes.get(folder.name)?.phases.filter(p => p.required).map(p => p.id);
      const due = plan && statusDue(plan, allowedStatuses(projectDir), checks && new Set(checks));
      return {
        worked: held.ok ? { ok: true, value: workedPhases(folder.name, now, plan, held.value) } : held,
        elsewhere: held.ok ? held.value.held.filter(({ spec }) => spec !== folder.name) : [],
        doctor: runDoctor(folder, context).filter(({ severity }) => severity === "error").map(({ file, problem }) => `${relative(folder.dir, file)}: ${problem}`),
        isJoined: plan !== undefined,
        ...(due && { statusDue: due }),
        ...(plan && (due === "done" || (plan.spec.status === "done" && plan.spec.followUps)) && { followUps: remainingWork(plan, prs) }),
      };
    },
  };
}
