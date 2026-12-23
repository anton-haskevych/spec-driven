import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { readClaimDocuments } from "../../claims/read-documents";
import type { ClaimDocument } from "../../claims/document";
import { loadWorkspaces } from "../../workspaces/list";
import { unsavedPaths } from "../../workspaces/changes";
import { claimsDir } from "../../claims/store";
import { contextPack, inferContextTarget } from "../../commands/context";
import { localListWithFallback, localStatus, observationRequest, observeProject, planProblem } from "../../commands/observe";
import { localGit } from "../../core/local-git";
import { parseContextRequest } from "../../context/request";
import { gitAt } from "../../core/git";
import { systemAsyncRunner, type Runner } from "../../core/run";
import { findSpecs, optionalSpec, resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { buildRuntimeBoard } from "../../board/runtime-board";
import { readLocalPlans, readPlansAt } from "../../plan/read-plans";
import { taskLine } from "../../plan/state-source";
import { documentsAt } from "../../mainline/main-documents";
import { publishedSettings } from "../../playbook/settings";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sessionLabel } from "../../sessions/label";
import type { SessionRef } from "../sessions";
import { sameSession } from "../identity";
import type { parseOrdinary } from "./invocation";
import { personaBindings } from "./personas";
import type { CommittedDocs } from "../../core/spec-docs";

type Request = ReturnType<typeof parseOrdinary>;
export function simpleRead({ mode, words, positionals }: Request) {
  return !positionals.length && ["resume", "status", "list"].includes(mode) && !words.includes("--published");
}

function localClaims(dir: string, runner: Runner) {
  const folder = claimsDir(gitAt(dir, runner));
  if (!folder.ok) return folder;
  return readClaimDocuments(folder.value, CLAUDE_CODE_SOURCE);
}

function pendingWork(cwd: string, spec: string, docs: readonly ClaimDocument[], cached: boolean, runner: Runner) {
  const locations = new Set(docs.filter(({ claim }) => claim.spec === spec).map(({ claim }) => claim.workspace));
  if (cached) locations.add(cwd);
  if (!locations.size) return [];
  const trees = loadWorkspaces(gitAt(cwd, runner));
  return [...locations].flatMap(path => {
    if (!trees.ok || !trees.value.some(tree => tree.path === path && !tree.prunable))
      return [`Cannot verify local work in ${path}.`];
    const folder = resolveSpec(path, spec);
    if (typeof folder === "string") return [`Cannot verify local ${spec} files in ${path}.`];
    const changes = unsavedPaths(gitAt(path, runner), [relative(path, folder.dir)]);
    if (!changes.ok) return [`Cannot verify local work in ${path}: ${changes.reason}`];
    if (!changes.value.length) return [];
    const paths = changes.value.toSorted((a, b) => Number(b.includes("/in-flight")) - Number(a.includes("/in-flight")));
    return [`Pending local work in ${path} (checked against cached refs): ${paths.slice(0, 5).join(", ")}` +
      (paths.length > 5 ? ` and ${paths.length - 5} more` : "")];
  });
}

// A pack reads a checkout. This one lasts as long as the command.
function asFolder(docs: CommittedDocs): string {
  const dir = mkdtempSync(join(tmpdir(), "spec-main-"));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  for (const [path, text] of docs.texts()) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function recentPlan(cwd: string, name: string, runner: Runner, local: SpecFolder | undefined) {
  const git = gitAt(cwd, runner);
  const branch = git.out(["symbolic-ref", "--short", "HEAD"]);
  const remote = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || !remote.ok || remote.value !== "origin/" + branch.value) return;
  const tip = git.out(["rev-parse", "--verify", remote.value]);
  if (!tip.ok || git.run(["merge-base", "--is-ancestor", "HEAD", tip.value]).code) return;
  if (local && git.run(["diff", "--quiet", "HEAD", tip.value, "--", relative(cwd, local.dir)]).code === 0) return;
  const base = documentsAt(git, tip.value);
  if (!base.ok) return "Cached default unavailable: " + base.reason;
  if (publishedSettings(base.value).settings.docs !== "main") return;
  const dir = asFolder(base.value);
  const spec = optionalSpec(dir, name);
  if (!spec || typeof spec === "string") return spec;
  return { spec, dir, note: "Showing cached " + remote.value + " at " + tip.value.slice(0, 8) +
    ". This checkout is behind. Local edits are excluded and remain untouched." };
}

export async function localReport(input: Request, cwd: string, runner: Runner, own: SessionRef) {
  const { mode, words } = input;
  const parsed = observationRequest([mode, ...words, ...(words.includes("--local") ? [] : ["--local"])]);
  if (!parsed.ok) return parsed;
  if (parsed.value.kind === "published-status") throw Error("Use published observation");
  const deps = { runner, asyncRunner: systemAsyncRunner, now: new Date(), readers: [], own, buildRuntimeBoard,
    legacySource: CLAUDE_CODE_SOURCE };
  if (parsed.value.kind === "status" && !words.includes("--local")) {
    const { name, phase } = parsed.value;
    const checkout = optionalSpec(cwd, name);
    if (typeof checkout === "string") return { ok: false as const, reason: checkout };
    const base = recentPlan(cwd, name, localGit(runner), checkout);
    if (typeof base === "string") return { ok: false as const, reason: base };
    const result = await localStatus(cwd, base?.spec ?? checkout ?? "no spec named " + name, phase, deps, base?.dir);
    return base && result.ok ? { ok: true as const, value: base.note + "\n" + result.value } : result;
  }
  if (mode === "list" && words.every(w => w === "--local")) return localListWithFallback(cwd, deps);
  return observeProject(cwd, parsed.value, deps);
}

export function ordinarySelection({ mode, words }: Request, cwd: string) {
  return parseContextRequest([mode, ...words], name => mode !== "execute" || findSpecs(cwd, name).length > 0);
}

export async function ordinaryContext(input: Request, cwd: string, root: string, runner: Runner, own: SessionRef, parsed = ordinarySelection(input, cwd)) {
  const { mode } = input;
  const claims = localClaims(cwd, runner);
  if (!claims.ok && mode !== "resume") throw Error(claims.reason);
  const readClaimsHere = () => claims.ok ? claims.value.flatMap(({ claim }) => claim.workspace === cwd ? [claim] : []) : [];
  const target = parsed.name ? { name: parsed.name, hint: parsed.hint } : inferContextTarget(cwd, parsed, { runner, readClaimsHere });
  if (typeof target === "string") {
    if (target && mode === "execute") return { ok: true as const, value: target };
    throw Error("Specify the existing spec to " + mode);
  }
  const request = { mode, ...target };
  const checkout = optionalSpec(cwd, request.name);
  if (typeof checkout === "string") throw Error(checkout);
  const recent = mode === "resume" || mode === "execute" ? recentPlan(cwd, request.name, runner, checkout) : undefined;
  if (mode === "resume" && typeof recent === "string") throw Error(recent);
  const base = typeof recent === "string" ? undefined : recent;
  const project = base?.dir ?? cwd;
  const spec = base?.spec ?? checkout;
  if (!existsSync(join(root, "skills/spec", mode + ".md"))) throw Error("Missing " + mode + " instructions");
  const beforeSync = mode === "review" && !input.positionals.length;
  const syncFirst = { ok: true as const, value: `Workflow: review · follow review.md\nRun sync-main, then context review ${request.name} before reviewing any files.` };
  if (!spec) {
    if (beforeSync) return syncFirst;
    throw Error("no spec named " + request.name);
  }
  const readPlans = mode === "review" && !beforeSync ? readPlansAt : readLocalPlans;
  const plans = readPlans(cwd, { runner }, new Date());
  const problem = planProblem(plans, [spec]);
  if (beforeSync && (problem || !plans.state(spec).hasProgress)) return syncFirst;
  if (problem) throw Error(problem);
  const orientation = base && mode === "execute" ? { ...request, mode: "resume" } : request;
  const text = await contextPack(project, orientation, {
    runner, observer: own, localPlans: plans, readClaimsHere, readHeld: () => heldByOtherSessions(claims.ok ? claims.value : [], cwd, own),
    ...(!claims.ok && { unavailableClaims: claims.reason }),
  });
  if (!text.startsWith("<spec-pack ")) {
    if (!plans.state(spec).hasProgress)
      return { ok: true as const, value: "Spec in prep. Follow prep.md for " + spec.name + "." };
    throw Error(text || "Missing spec context for " + spec.name);
  }
  const reviewers = mode === "review" ? personaBindings(cwd, root, true) : undefined;
  if (reviewers && !reviewers.ok) return reviewers;
  const joined = mode === "review" && plans.joined(spec.name);
  const tasks = joined && joined.phases.flatMap(phase => [
    `#### Phase ${phase.id} · ${phase.title}`, ...phase.tasks.map(taskLine),
  ]);
  return { ok: true as const, value: [
    "Workflow: " + mode + " · follow " + mode + ".md",
    base?.note, base && mode === "execute" ? "Orientation only. Load the requested execute context in the up-to-date worktree before claiming or editing." : "",
    ...(mode === "review" && beforeSync ? ["Authors: use the bound launch review " + spec.name +
      " command in native-entry.md. Reviewers: sync-main, then context review " + spec.name + "."] : []),
    mode === "review" && !beforeSync ? "Live caller verified. Check claim list separately. No work reserved."
      : "Local context. Live and remote ownership not checked. No work reserved.",
    ...(mode === "resume" || mode === "execute" ? pendingWork(cwd, spec.name, claims.ok ? claims.value : [], !!base, runner) : []),
    ...(mode === "resume" ? ["Stage A only. Wait for the user's selection."] : []),
    text, tasks && ["### Board tasks for review", ...tasks].join("\n"), reviewers?.value,
  ].filter(Boolean).join("\n\n") };
}

function heldByOtherSessions(docs: readonly ClaimDocument[], cwd: string, own: SessionRef) {
  return new Map(docs.filter(({ claim }) => claim.workspace !== cwd || !sameSession(claim.ref, own))
    .map(({ claim }) => [claim.spec + "#" + claim.phase, sessionLabel(claim.sessionName, claim.ref.id)] as const));
}
