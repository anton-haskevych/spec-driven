import { executionDeps } from "./crew/runtime";
import { type CrewDeps } from "../crew/deps";
import { startHold } from "./claim-hold";
import { startIndependent } from "../crew/independent";
import { legacyClaudeRef } from "../sessions/own";
import { appendFileSync, lstatSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Result } from "../core/result";
import { ranOutOfTime, systemRunner, type Runner } from "../core/run";
import { type SessionLaunch } from "../launch/command-line";
import { checkoutPath, launchRequest, LAUNCH_USAGE, terminalWord } from "../launch/request";
import { inCheckout, prepareClaude } from "../runtime/claude/launch";
import { launchedLine } from "../launch/title";
import { claudeOn } from "./crew/worker-hosts";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../launch/place-for-launch";
import type { Env } from "../core/env";
import { pickTerminal, terminalPlan } from "../launch/terminal";
import { placeTree } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { renderPlacement } from "../trees/render-placement";
import { systemPlaceDeps } from "./trees";

export { LAUNCH_USAGE } from "../launch/request";

interface LaunchArgs {
  positionals: string[];
  brief?: string;
}

interface LaunchDeps {
  place: PlaceFn;
  crew?: CrewDeps;
  env: Env;
  runner: Runner;
}

function systemLaunchDeps(projectDir: string): LaunchDeps {
  const place: PlaceFn = (spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps()));
  return { place, env: process.env, runner: systemRunner, crew: executionDeps() };
}

export async function launchCommand(projectDir: string, args: readonly string[], deps: LaunchDeps = systemLaunchDeps(projectDir)): Promise<string> {
  if (!checkoutPath(projectDir)) return "launch: invalid checkout path";
  const parsed = parseLaunchArgs(projectDir, args);
  if (!parsed.ok) return `launch: ${parsed.reason}`;
  const { positionals, brief } = parsed.value;
  const request = launchRequest(positionals);
  if (!request.ok) return `launch: ${request.reason}`;
  const { place, env, runner } = deps;
  const launch = prepareClaude(request.value, env);
  if (!launch.ok) return `launch: ${launch.reason}`;
  const { subCommand, spec, target } = request.value;
  if (target === undefined) return openTerminal(inCheckout(projectDir, launch.value), env, runner);

  const held = subCommand === "execute" ? startHold(projectDir, { runner }, { spec, phase: target, claim: "new", published: true }) : undefined;
  if (held) return `launch: ${spec} phase ${target}: ${held.reason}`;
  const reserved = deps.crew && subCommand === "execute"
    ? await startIndependent(projectDir, deps.crew, spec, target, false) : undefined;
  if (reserved && !reserved.ok) return "launch: " + reserved.reason;
  const slot = reserved?.value;
  const placed = await placeForLaunch({ subCommand, spec, target }, place)
    .catch((error: unknown) => ({ ok: false as const, reason: "placement failed: " + String(error) }));
  if (!placed.ok || !checkoutPath(placed.value.path)) {
    const reason = "launch: " + (placed.ok ? "invalid placed checkout path" : placed.reason);
    return slot ? slot.failedPlacement(reason) : reason;
  }
  const placement = renderPlacement(placed);
  const cwd = placed.value.path;
  // Orca names the chat itself, so an id reserved here would refuse the chat its own claim.
  if (slot && brief === undefined && pickTerminal(env) === "orca") {
    if (!await slot.withdrawFor(cwd)) return slot.failedPlacement("launch: checkout already reserved or changed");
    return [placement, openTerminal(inCheckout(cwd, launch.value), env, runner)].join("\n");
  }
  const session = slot && brief === undefined ? legacyClaudeRef(crypto.randomUUID()) : undefined;
  const command = session ? launch.value.command.replace(/^claude /, "claude --session-id " + session.id + " ") : launch.value.command;
  const inTree = inCheckout(cwd, { ...launch.value, command });
  const bound = slot && await slot.bind(cwd, session);
  if (bound && !bound.ok) return slot.failedPlacement("launch: " + bound.reason);
  if (brief === undefined) return [placement, openTerminal(inTree, env, runner)].join("\n");
  const notes = freshTreeNotes(placement);
  if (notes.length > 0) appendFileSync(brief, `\n${notes.join("\n")}\n`);
  const { title, prompt } = launch.value;
  const outcome = await claudeOn(runner, env).start({ cwd, title, prompt, permissions: "bypass", brief }, async (_, issue) => void issue());
  if (outcome.kind === "not-started" && slot) return slot.failedPlacement("launch: " + outcome.reason);
  if (outcome.kind !== "started") return slot ? "launch: dispatch unconfirmed. Preserve the reservation." : placement + "\nlaunch: " + outcome.reason;
  if (slot && !(await slot.bind(cwd, undefined, outcome.worker.id)).ok) return "launch: dispatch unconfirmed. Preserve the reservation.";
  return [placement, launchedLine(outcome.worker.id, title)].join("\n");
}

function parseLaunchArgs(projectDir: string, args: readonly string[]): Result<LaunchArgs> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: { bg: { type: "boolean" }, brief: { type: "string" } }, allowPositionals: true, strict: true, tokens: true });
  } catch {
    return { ok: false, reason: `usage: ${LAUNCH_USAGE}` };
  }
  const seen = new Set<string>();
  for (const token of parsed.tokens) {
    if (token.kind !== "option") continue;
    if (seen.has(token.name)) return { ok: false, reason: `duplicate --${token.name}` };
    seen.add(token.name);
  }
  const { bg, brief } = parsed.values;
  if (!bg && brief === undefined) return { ok: true, value: { positionals: parsed.positionals } };
  if (!bg || brief === undefined) return { ok: false, reason: "--bg and --brief <file> go together" };
  if (parsed.positionals[2] === undefined) return { ok: false, reason: "--bg needs a phase or PR group" };
  const briefPath = resolve(projectDir, brief);
  if (!terminalWord(brief) || !regularFile(briefPath)) return { ok: false, reason: `no brief file ${brief}` };
  return { ok: true, value: { positionals: parsed.positionals, brief: briefPath } };
}

function regularFile(path: string): boolean {
  try { return lstatSync(path).isFile(); }
  catch { return false; }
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
