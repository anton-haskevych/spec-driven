import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { readClaimDocuments } from "../../claims/read-documents";
import { claimsDir } from "../../claims/store";
import { contextPack } from "../../commands/context";
import { observationRequest, observeProject, planProblem } from "../../commands/observe";
import { observeSpec } from "../../commands/observe-spec";
import { parseContextRequest } from "../../context/request";
import { gitAt } from "../../core/git";
import { systemAsyncRunner, type Runner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { buildRuntimeBoard } from "../../board/runtime-board";
import { readLocalPlans } from "../../plan/read-plans";
import { baseProject } from "../../mainline/load";
import { loadSettings } from "../../playbook/settings";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sessionLabel } from "../../sessions/label";
import type { SessionRef } from "../sessions";
import type { parseOrdinary } from "./invocation";
import { personaBindings } from "./personas";

type Request = ReturnType<typeof parseOrdinary>;
export function simpleRead({ mode, words, positionals }: Request) {
  return !positionals.length && ["resume", "status", "list"].includes(mode) && !words.includes("--published");
}

function localClaims(dir: string, runner: Runner) {
  const folder = claimsDir(gitAt(dir, runner));
  if (!folder.ok) return folder;
  const docs = readClaimDocuments(folder.value, CLAUDE_CODE_SOURCE);
  if (!docs.ok) return docs;
  return new Map(docs.value.map(({ claim }) => [claim.spec + "#" + claim.phase, sessionLabel(claim.sessionName, claim.ref.id)]));
}

async function recentPlan(cwd: string, name: string, runner: Runner) {
  const git = gitAt(cwd, runner);
  const branch = git.out(["symbolic-ref", "--short", "HEAD"]);
  const remote = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || !remote.ok || remote.value !== "origin/" + branch.value) return;
  const tip = git.out(["rev-parse", "--verify", remote.value]);
  if (!tip.ok || git.run(["merge-base", "--is-ancestor", "HEAD", tip.value]).code) return;
  const local = resolveSpec(cwd, name);
  if (typeof local !== "string" && git.run(["diff", "--quiet", "HEAD", tip.value, "--", relative(cwd, local.dir)]).code === 0) return;
  const base = await baseProject(git, tip.value);
  if (!base.ok || loadSettings(base.value.dir, "origin").docs !== "main") return;
  const spec = resolveSpec(base.value.dir, name);
  if (typeof spec === "string") return;
  return { dir: base.value.dir, note: "Showing cached " + remote.value + " at " + tip.value.slice(0, 8) +
    ". This checkout is behind. Local edits are excluded and remain untouched." };
}

export async function localReport(input: Request, cwd: string, runner: Runner, own: SessionRef) {
  const { mode, words } = input;
  const parsed = observationRequest([mode, ...words, ...(words.includes("--local") ? [] : ["--local"])]);
  if (!parsed.ok) return parsed;
  if (parsed.value.kind === "published-status") throw Error("Use published observation");
  const deps = { runner, asyncRunner: systemAsyncRunner, now: new Date(), readers: [], own, buildRuntimeBoard,
    legacySource: CLAUDE_CODE_SOURCE };
  const base = parsed.value.kind === "status" && !words.includes("--local") ? await recentPlan(cwd, parsed.value.name, runner) : undefined;
  if (base && parsed.value.kind === "status") {
    const plans = readLocalPlans(cwd, { runner }, deps.now);
    const spec = resolveSpec(base.dir, parsed.value.name);
    if (typeof spec === "string") throw Error(spec);
    const problem = planProblem(plans, [spec]);
    if (problem) throw Error(problem);
    const result = await observeSpec(base.dir, { ...parsed.value, local: false }, plans, [], deps);
    return result.ok ? { ok: true as const, value: base.note + "\n" + result.value } : result;
  }
  const report = await observeProject(cwd, parsed.value, deps);
  if (report.ok || mode !== "list" || words.some(w => w !== "--local")) return report;
  const table = await observeProject(cwd, { kind: "table", args: [], local: true }, deps);
  return table.ok ? { ok: true as const, value: table.value + "\n\nBoard unavailable: " + report.reason } : table;
}

export async function ordinaryContext(input: Request, cwd: string, root: string, runner: Runner) {
  const { mode, words } = input;
  const request = parseContextRequest([mode, ...words], () => true);
  if (!request.name) throw Error("Specify the existing spec to " + mode);
  const base = mode === "resume" || mode === "execute" ? await recentPlan(cwd, request.name, runner) : undefined;
  const project = base?.dir ?? cwd;
  const spec = resolveSpec(project, request.name);
  if (typeof spec === "string") throw Error(spec);
  if (!existsSync(join(root, "skills/spec", mode + ".md"))) throw Error("Missing " + mode + " instructions");
  const plans = readLocalPlans(cwd, { runner }, new Date());
  const problem = planProblem(plans, [spec]);
  if (problem) throw Error(problem);
  const held = localClaims(cwd, runner);
  const uncertain = "ok" in held;
  if (uncertain && mode !== "resume") throw Error(held.reason);
  const orientation = base && mode === "execute" ? { ...request, mode: "resume" } : request;
  const text = await contextPack(project, orientation, {
    runner, localPlans: plans, readClaimsHere: () => [], readHeld: () => uncertain ? new Map() : held,
    ...(uncertain && { unavailableClaims: held.reason }),
  });
  if (!text.startsWith("<spec-pack ")) {
    if (!plans.state(spec).hasProgress)
      return { ok: true as const, value: "Spec in prep. Follow prep.md for " + spec.name + "." };
    throw Error(text || "Missing spec context for " + spec.name);
  }
  const reviewers = mode === "review" ? personaBindings(cwd, root, true) : undefined;
  if (reviewers && !reviewers.ok) return reviewers;
  return { ok: true as const, value: [
    "Workflow: " + mode + " · follow " + mode + ".md",
    base?.note, base && mode === "execute" ? "Orientation only. Load the requested execute context in the up-to-date worktree before claiming or editing." : "",
    "Local context. Live and remote ownership not checked. No work reserved.",
    ...(mode === "resume" ? ["Stage A only. Wait for the user's selection."] : []),
    text, reviewers?.value,
  ].filter(Boolean).join("\n\n") };
}
