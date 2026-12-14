import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CLAIM_REFS } from "../claims/remote-payload";
import { parseJson } from "../core/json";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { launchTitle } from "../launch/title";
import { prepareClaude, shellQuote } from "../runtime/claude/launch";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { digest, inviteFile } from "../runtime/claude/interactive-witness";
import { currentCheckout } from "../runtime/codex/terminal-proof";
import { readProofFile } from "../runtime/codex/launch-witness";
import { sameSource } from "../runtime/identity";
import { defaultClaudeHome } from "../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { sdkEvidence } from "./installed-claude-board-stream";
import { load, readSdkLog, tool, validInit } from "./installed-claude-file-stream";
import { launchInput } from "./installed-claude-launch-input";
import { ProofRefusal } from "./installed-file-proof-catalogs";
import { checkLaunchProject } from "./installed-launch-project";

export function nativeHome() {
  const home = defaultClaudeHome({});
  if (process.env.CLAUDE_CONFIG_DIR !== undefined || realpathSync.native(home) !== home
    || realpathSync.native(join(home, "sessions")) !== join(home, "sessions"))
    throw new ProofRefusal("Use the physical default Claude home.");
  return home;
}

export function trialProject(root: string) {
  const sandbox = checkLaunchProject(root);
  const { pilot, origin } = sandbox;
  const common = join(pilot, ".git");
  const state = join(common, "spec-board");
  const local = join(state, "claims");
  const refs = gitAt(origin, systemRunner).out(["for-each-ref", "--format=%(objectname) %(refname)"]);
  if (!refs.ok || refs.value.includes(" " + CLAIM_REFS + "/") || root.startsWith(nativeHome() + "/")
    || (lstatSync(local, { throwIfNoEntry: false }) && (!lstatSync(local).isDirectory() || readdirSync(local).length)))
    throw new ProofRefusal("Expected a disposable project without claims.");
  return { ...sandbox, common, state, refs: refs.value };
}

export function launchScope(setup: string[]) {
  const [installer, socket, claude, revision, root] = setup;
  if (!installer || !socket || !claude || !revision || !root || setup.length !== 5) return;
  const project = trialProject(root);
  const { pilot, target: cwd, common, state } = project;
  const launches = pendingInteractiveLaunches(state);
  if (!launches.ok || launches.value.length !== 1) return;
  const [attempt] = launches.value;
  if (!attempt || attempt.observed || attempt.target.cwd !== cwd || attempt.target.mode !== "execute"
    || attempt.target.spec !== "alpha" || attempt.target.phase !== "1"
    || !sameSource(attempt.target.installation.source, CLAUDE_CODE_SOURCE)
    || !currentCheckout(pilot, attempt.target, systemRunner)) return;
  const { id, target: { installation } } = attempt;
  const file = inviteFile(common, id);
  const invitation = readProofFile(file);
  if (!invitation || !/^[a-f0-9]{64}$/.test(invitation) || lstatSync(file + ".witness", { throwIfNoEntry: false })
    || installation.revision !== revision || !installation.root.startsWith(claude + "/")) return;
  const tools = join(installation.root, "skills/spec/tools");
  const prepared = prepareClaude({ subCommand: "execute", spec: "alpha", target: "1", hold: false }, {});
  if (!prepared.ok) return;
  const env = { PROOF_CODEX_HOME: installer, PROOF_SOCKET: socket, PROOF_CLAUDE_HOME: claude,
    PROOF_REVISION: revision, PROOF_ROOT: root, PROOF_SOURCE: "sdk", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME!,
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME!, GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL!,
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL! };
  const command = "printf '%s\\n' 'execute alpha 1' | " + Object.entries(env).map(([name, value]) =>
    name + "=" + shellQuote(value)).join(" ") + " " + shellQuote(process.execPath) + " --preload "
    + shellQuote(join(tools, "tests/installed-claude-launch-receiver.ts"))
    + " " + shellQuote(join(tools, "spec.ts")) + " context -";
  const receipt = join(root, "evidence", "claude-" + id + ".json");
  const adapter = { sessionId: id, cwd, title: launchTitle("alpha", "execute", "1"), prompt: prepared.value.prompt,
    pluginRoot: installation.root, revision, version: installation.version, command, init: join(root, "claude-init.json") };
  return { root, attempt, invitation, adapter, receipt, common, state, refs: project.refs, key: project.key };
}

export type LaunchScope = NonNullable<ReturnType<typeof launchScope>>;

export function sdkReceipt(scope: LaunchScope, caller: ClaudeEntryReceipt) {
  const { adapter, attempt, common, invitation, root } = scope;
  const { sessionId, cwd, revision, version, pluginRoot } = adapter;
  if (readProofFile(scope.receipt + ".invited") !== digest(scope)
    || caller.common !== common || caller.cwd !== cwd || caller.ref.id !== sessionId
    || !sameSource(caller.ref.source, CLAUDE_CODE_SOURCE)
    || !isDeepStrictEqual(caller.assetsAtEntry, { root: pluginRoot, version, revision })) return;
  const data = sdkEvidence(root, nativeHome(), caller);
  if (!data) {
    const init = load(adapter.init, 1024 * 1024);
    if (!validInit(parseJson(init.text), caller)) return;
    const log = readSdkLog(nativeHome(), caller);
    const input = log && launchInput(log.text, adapter);
    if (!input) return;
    return JSON.stringify({ caller, firstTurn: input.firstTurn,
      pin: digest([attempt, invitation, caller, init, log.id, input]) });
  }
  if (data.turns.turns.length !== 1 || data.turns.current.turnIndex !== 1
    || data.turns.current.text !== adapter.prompt) return;
  const calls = [...data.stream.current.events].filter(([, event]) => isRecord(event.message)
    && Array.isArray(event.message.content) && event.message.content.some(block => isRecord(block) && block.type === "tool_use"));
  const [call] = calls;
  if (!call || calls.length !== 1 || tool(call[1])?.[1] !== adapter.command) return;
  return JSON.stringify({ caller, firstTurn: data.turns.current.id,
    pin: digest([attempt, invitation, caller, data.init, data.turns, call[0], tool(call[1])]) });
}
