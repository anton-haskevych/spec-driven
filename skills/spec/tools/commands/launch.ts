import { parseArgs } from "node:util";
import type { OpeningTab, TabPlaces } from "../claims/phase-places";
import type { Env } from "../core/env";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { gitAt } from "../core/git";
import { projectHere } from "../workspaces/clone-hub";
import { deferStart, localReviewMatches } from "../launch/document-starts";
import type { StartIdentity } from "../runtime/worker-host";
import { openChat, type AuthorWords } from "../launch/open-chat";
import { openTerminal } from "../runtime/claude/terminal";
import type { Opened } from "../launch/opened";
import { placeForLaunch, type PlaceFn } from "../launch/place-for-launch";
import { checkoutPath, launchRequest, LAUNCH_USAGE, type LaunchRequest } from "../launch/request";
import { startHold } from "../plan/release-request";
import { inCheckout } from "../launch/command-line";
import { prepareClaude } from "../runtime/claude/launch";
import { appOf } from "../runtime/identity";
import type { WorkerHost } from "../runtime/worker-host";
import { ownSessionId } from "../sessions/own";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { renderPlacement } from "../trees/render-placement";
import type { CrewsAtHand } from "./crew/open-crews";
import { leadBack } from "./crew/lead-back";
import { tabsInHub } from "./crew/phase-places";
import { executionDeps } from "./crew/runtime";
import { workerHosts } from "./crew/worker-hosts";
import { systemPlaceDeps } from "./trees";

export { LAUNCH_USAGE } from "../launch/request";

interface LaunchDeps {
  project?: string;
  deferred?: {
    check(cwd:string): string | undefined;
    record(identity:StartIdentity): boolean;
    result(opened:Opened): void;
    // Nobody has to ask for this start again.
    settled(): void;
  };
  place: PlaceFn;
  tabs?: TabPlaces;
  // What the overseer of the phase's own crew hears instead.
  leadBack?(spec: string, phase: string): string | undefined;
  env: Env;
  runner: Runner;
  codex?: Pick<WorkerHost, "start" | "find">;
}

export function systemLaunchDeps(projectDir: string, { crews, deps = executionDeps() }: CrewsAtHand = {}): LaunchDeps {
  const place: PlaceFn = (spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps()));
  const { env, runner, hosts } = deps;
  return { project: crews?.project ?? projectHere(gitAt(projectDir,runner))?.project, place: deps.place ?? place, env, runner, codex: hosts.codex, ...(crews && { tabs: tabsInHub(crews, projectDir, deps), leadBack: (spec, phase) => leadBack(crews, projectDir, deps, spec, phase) }) };
}

export async function launchCommand(projectDir: string, args: readonly string[], deps: LaunchDeps = systemLaunchDeps(projectDir)): Promise<string> {
  if (!checkoutPath(projectDir)) return "launch: invalid checkout path";
  const words = wordsOf(args);
  if (!words) return `launch: usage: ${LAUNCH_USAGE}`;
  const request = launchRequest(words.positionals);
  if (!request.ok) return `launch: ${request.reason}`;
  const { subCommand, spec, target } = request.value;
  const back = subCommand === "execute" && target !== undefined ? deps.leadBack?.(spec, target) : undefined;
  if (back) {
    deps.deferred?.settled();
    return `launch: ${back}`;
  }
  const opener = openerFor(request.value, words, deps);
  if (!opener.ok) return `launch: ${opener.reason}`;
  const { place, runner, deferred } = deps;
  if (deps.project && !deferred && !(subCommand === "review" && localReviewMatches(deps.project,spec,projectDir,runner))) {
    const waiting = deferStart(deps.project, spec, deps.env, {kind:"launch",root:projectDir,args});
    if (waiting) return waiting;
  }
  const open = async (cwd:string): Promise<Opened> => {
    const problem = deferred?.check(cwd);
    if (problem) return {line:problem, notStarted:problem};
    const result = await opener.value(cwd);
    deferred?.result(result);
    return result;
  };
  if (target === undefined) return (await open(projectDir)).line;

  const held = subCommand === "execute" ? startHold(projectDir, { runner }, { spec, phase: target, claim: "new" }) : undefined;
  if (held) return `launch: ${spec} phase ${target}: ${held.reason}`;
  const opening = subCommand === "execute" ? await deps.tabs?.open(spec, target) : undefined;
  if (opening && !opening.ok) return "launch: " + opening.reason;
  const placed = await placeForLaunch({ subCommand, spec, target }, place)
    .catch((error: unknown) => ({ ok: false as const, reason: "placement failed: " + String(error) }));
  if (!placed.ok || !checkoutPath(placed.value.path)) return givenUp(opening?.value, placed.ok ? "invalid placed checkout path" : placed.reason);
  const { path, branch } = placed.value;
  const tab = await opening?.value.placedIn(path, branch);
  if (tab && !tab.ok) return givenUp(opening?.value, tab.reason);
  const { line, notStarted } = await open(path);
  return notStarted === undefined ? [renderPlacement(placed), line].join("\n") : givenUp(opening?.value, notStarted);
}

// A new session opens in the app of whoever asks.
function openerFor(request: LaunchRequest, words: AuthorWords, { env, runner, deferred, codex = workerHosts.codex }: LaunchDeps): Result<(cwd: string) => Promise<Opened>> {
  const asks = ownSessionId(env);
  if (asks !== undefined && appOf(asks) === "codex") return { ok: true, value: (cwd) => openChat(codex, cwd, request, words, deferred?.record) };
  if (words.prompt || words.context) return { ok: false, reason: "--prompt and --context only reach a reviewer that a Codex session launches" };
  const launch = prepareClaude(request, env);
  return launch.ok ? { ok: true, value: async (cwd) => {
    if (deferred && !deferred.record({cwd,title:launch.value.title,sentAt:new Date().toISOString()}))
      return {line:"launch: this start is already pending"};
    return openTerminal(inCheckout(cwd, launch.value), env, runner);
  } } : launch;
}

async function givenUp(tab: OpeningTab | undefined, reason: string): Promise<string> {
  const stuck = await tab?.giveUp(reason);
  return `launch: ${reason}${stuck ?? ""}`;
}

function wordsOf(args: readonly string[]): AuthorWords & { positionals: string[] } | undefined {
  const isReview = args[0] === "review";
  try {
    const { positionals, values } = parseArgs({ args: [...args], allowPositionals: true, strict: true,
      options: isReview ? { prompt: { type: "string", multiple: true }, context: { type: "string", multiple: true } } : {} });
    return { positionals, ...values };
  } catch {
    return undefined;
  }
}
