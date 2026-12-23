import { parseArgs } from "node:util";
import type { OpeningTab, TabPlaces } from "../claims/phase-places";
import type { Result } from "../core/result";
import { ranOutOfTime, systemRunner, type Runner } from "../core/run";
import { type SessionLaunch } from "../launch/command-line";
import { checkoutPath, launchRequest, LAUNCH_USAGE } from "../launch/request";
import { inCheckout, prepareClaude } from "../runtime/claude/launch";
import { placeForLaunch, type PlaceFn } from "../launch/place-for-launch";
import type { Env } from "../core/env";
import { pickTerminal, terminalPlan } from "../launch/terminal";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { renderPlacement } from "../trees/render-placement";
import { tabsInFiles } from "./claim-files";
import { startHold } from "./claim-hold";
import { executionDeps } from "./crew/runtime";
import { systemPlaceDeps } from "./trees";

export { LAUNCH_USAGE } from "../launch/request";

interface LaunchDeps {
  place: PlaceFn;
  tabs?: TabPlaces;
  env: Env;
  runner: Runner;
}

function systemLaunchDeps(projectDir: string): LaunchDeps {
  const place: PlaceFn = (spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps()));
  const { env } = process;
  return { place, env, runner: systemRunner, tabs: tabsInFiles(projectDir, executionDeps(), pickTerminal(env) === "orca") };
}

export async function launchCommand(projectDir: string, args: readonly string[], deps: LaunchDeps = systemLaunchDeps(projectDir)): Promise<string> {
  if (!checkoutPath(projectDir)) return "launch: invalid checkout path";
  const positionals = wordsOf(args);
  if (!positionals) return `launch: usage: ${LAUNCH_USAGE}`;
  const request = launchRequest(positionals);
  if (!request.ok) return `launch: ${request.reason}`;
  const { place, env, runner } = deps;
  const launch = prepareClaude(request.value, env);
  if (!launch.ok) return `launch: ${launch.reason}`;
  const { subCommand, spec, target } = request.value;
  if (target === undefined) return openTerminal(inCheckout(projectDir, launch.value), env, runner);

  const held = subCommand === "execute" ? startHold(projectDir, { runner }, { spec, phase: target, claim: "new", published: true }) : undefined;
  if (held) return `launch: ${spec} phase ${target}: ${held.reason}`;
  const opening = subCommand === "execute" ? await deps.tabs?.open(spec, target) : undefined;
  if (opening && !opening.ok) return "launch: " + opening.reason;
  const placed = await placeForLaunch({ subCommand, spec, target }, place)
    .catch((error: unknown) => ({ ok: false as const, reason: "placement failed: " + String(error) }));
  if (!placed.ok || !checkoutPath(placed.value.path)) return givenUp(opening?.value, placed.ok ? "invalid placed checkout path" : placed.reason);
  const { path, branch } = placed.value;
  const tab = await opening?.value.placedIn(path, branch);
  if (tab && !tab.ok) return givenUp(opening?.value, tab.reason);
  const session = tab?.value.session;
  const command = session ? launch.value.command.replace(/^claude /, "claude --session-id " + session + " ") : launch.value.command;
  // Without a terminal the user opens the tab by hand, so its place stays as well.
  return [renderPlacement(placed), openTerminal(inCheckout(path, { ...launch.value, command }), env, runner)].join("\n");
}

async function givenUp(tab: OpeningTab | undefined, reason: string): Promise<string> {
  const stuck = await tab?.giveUp(reason);
  return `launch: ${reason}${stuck ?? ""}`;
}

function wordsOf(args: readonly string[]): string[] | undefined {
  try {
    return parseArgs({ args: [...args], allowPositionals: true, strict: true }).positionals;
  } catch {
    return undefined;
  }
}

function openTerminal(launch: SessionLaunch, env: Env, runner: Runner): string {
  const runYourself = `launch: run this in a new terminal: ${launch.shellLine}`;

  const plan = terminalPlan(launch, env);
  if (!plan.ok) return pickTerminal(env) ? `${runYourself} (${plan.reason})` : runYourself;
  const { terminal, argv } = plan.value;
  const result = runner.run(argv, { timeoutMs: 15_000 });
  if (ranOutOfTime(result)) return `launch: ${terminal} outcome unknown. Check for ${launch.title} before retrying.`;
  if (result.code === 0) return `Launched: ${terminal}${terminal === "iTerm" ? tabNote(result.stdout) : ""} — ${launch.title}`;
  return `${runYourself} (${terminal}: ${result.stderr.trim().split("\n")[0] ?? `exit ${result.code}`})`;
}

const LAST_SHORTCUT_TAB = 9;

function tabNote(stdout: string): string {
  const tab = stdout.trim();
  if (!/^[1-9]\d*$/.test(tab)) return "";
  return Number(tab) <= LAST_SHORTCUT_TAB ? ` tab ${tab} (⌘${tab})` : ` tab ${tab}`;
}
