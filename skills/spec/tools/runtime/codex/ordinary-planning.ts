import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { cardFlags, isSupportCase } from "../../commands/card/flags";
import { isCardId } from "../../cards/paths";
import { planningBody } from "../../context/planning";
import { loadSettings } from "../../playbook/settings";
import { gitAt, type Git } from "../../core/git";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { run } from "../../dispatch";
import { SPEC_NAME } from "../../launch/title";
import { jobInventory } from "../claude/job-inventory";
import { withSessionHost } from "../crew-host";
import { sameSession } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import type { PlanningMode } from "../workflow-capabilities";
import { codexIdentity, taxonomy, type CodexEntryDeps } from "./entry";
import { inspectCandidate } from "./candidate";
import { commandSessions } from "./verify-session";
import type { OrdinaryRequest } from "./invocation";
import { liveSession } from "./native-crew";
import { personaBindings } from "./personas";

// Planning takes no phase claim. Keep execution, crew control, bulk imports and
// unrelated writes out of the shared dispatcher even on a follow-up command.
function allows(mode: PlanningMode, spec: string | undefined, args: string[], words: string[]) {
  const [command, action, target, name] = args;
  switch (command) {
    case "settings": case "graph": case "gates": case "doctor": case "playbooks": case "ready":
    case "sync-main": return true;
    case "push": return args.length === 1;
    case "list": return !!action && !action.startsWith("--");
    case "lessons": return ["candidates", "recall", "similar"].includes(action ?? "");
    case "publish-docs": case "resolve-docs": case "close-check": return !!spec && action === spec;
    case "session": return !!spec && (action === "end" || (action === "register" && target === mode && name === spec));
    case "plan": return mode === "create" && action === "apply" && target === spec;
    case "card": {
      if (action === "list" || action === "check") return true;
      if (action === "update") return !!target && (mode !== "idea" || words.includes(target));
      if (action === "close" || action === "drop") return mode === "idea" && !!target && words.includes(target);
      if (mode === "create") return false;
      if (action === "cover") return mode === "prep" && name === spec && args.length === 4;
      const flags = cardFlags(args.slice(2))?.values;
      if (!flags || (action !== "add" && action !== "import")) return false;
      if (action === "add" && (flags.app !== "codex" || flags.ref)) return false;
      return mode === "idea" ? !flags.cover && (action === "import" || flags.commitment === "idea")
        : flags.cover?.length === 1 && flags.cover[0] === spec;
    }
    default: return false;
  }
}

function checkPublication(git: Git, cwd: string, spec: string | undefined, command: string) {
  const settings = loadSettings(cwd);
  if (command === "push" && (spec ? settings.docs !== "branch" : settings.board.record))
    throw Error("Use the project's planning publication policy");
  const changes = git.run(["log", "--root", "--name-only", "--no-renames", "--format=", "-z", "HEAD", "--not", "--remotes=origin"]);
  if (changes.code || changes.stdout.split("\0").some(path => path && !path.startsWith("docs/specs/_backlog/") &&
    (!spec || !path.startsWith("docs/specs/" + spec + "/"))))
    throw Error("Cannot publish unrelated work with this plan");
}

function supportCard(target: string, args: string[]) {
  const [command, action, name, ...rest] = args;
  if (command !== "card") return false;
  if (action === "list" || action === "check") return target === "board";
  if (!name || name !== target || name.startsWith("-")) return false;
  if (action === "tag") {
    if (isCardId(name)) return rest.length > 0 && rest.every(t => t.trim() && !t.startsWith("-"));
    return rest.length === 4 && rest[0] === "--kind" && rest[1] === "area" && rest[2] === "--summary" && !!rest[3]?.trim();
  }
  if (action === "close") return isCardId(name) && rest.length === 1 && !!rest[0]?.trim();
  const parsed = cardFlags(args.slice(2));
  if (!parsed || parsed.positionals.length !== 1) return false;
  const flags = parsed.values;
  if (action === "update") return isCardId(name) && flags.note !== "none" && Object.keys(flags).every(key =>
    ["note", "priority", "due", "status", "if-version"].includes(key));
  return action === "add" && flags.app === "codex" && flags.commitment === "asked"
    && isSupportCase(flags.ref) && !!flags.quote?.trim() && !!flags.note?.trim() && !!flags.priority && !!flags.tag?.length
    && Object.keys(flags).every(key => ["app", "commitment", "note", "priority", "due", "tag", "quote", "ref"].includes(key));
}

export async function ordinaryPlanning(input: OrdinaryRequest, mode: PlanningMode | "support", words: string[], cwd: string, deps: CodexEntryDeps) {
  const { revision, positionals: args } = input;
  const git = gitAt(cwd, deps.runner);
  const spec = mode === "idea" || mode === "support" ? undefined : words[0];
  if (mode === "support") {
    if (input.alias !== "support" || !supportCard(input.request, args)) throw Error("Outside the selected support card");
    const manifest = git.out(["show", "HEAD:.claude-plugin/plugin.json"]);
    const plugin = manifest.ok && parseJson(manifest.value);
    if (!isRecord(plugin) || plugin.name !== "spec-driven" || !existsSync(join(cwd, "skills/spec-support/SKILL.md"))
      || !loadSettings(cwd, deps.runner).board.record)
      throw Error("Use the plugin source checkout with its board enabled");
  } else {
    if (mode !== "idea" && (!spec || !SPEC_NAME.test(spec) || words.length !== 1))
      throw Error("Use the agreed spec name for " + mode);
    if (args.length && !allows(mode, spec, args, words)) throw Error("Command outside the requested " + mode + " workflow");
  }
  const identity = codexIdentity(revision, deps);
  if (!identity.ok) return identity;
  const own = identity.value;
  const revalidate = () => {
    const actual = inspectCandidate(deps.assets.root);
    const actor = codexIdentity(revision, deps);
    return actual.ok && actual.value.revision === revision && actor.ok && sameSession(actor.value, own)
      && process.cwd() === cwd && realpathSync.native(cwd) === cwd;
  };
  const observer: CodexEntryDeps = args[0] === "publish-docs" && args.length === 2
    ? { ...deps, observe: request => deps.observe({ ...request, publication: { ...deps.assets, revalidate } }) } : deps;
  const observed = await commandSessions(args, cwd, own, observer, cwd);
  if (!observed.ok) return observed;
  const { sessions, sessionScope } = observed.value;
  const author = sessions.find(s => sameSession(s.ref, own));
  if (!author || author.parent || author.status !== "busy") throw Error("Planning requires the active author session");
  if (mode === "support" && (author.nonRoot || author.attention)) throw Error("Spec Support requires an active root session");
  const top = git.out(["rev-parse", "--show-toplevel"]);
  if (!top.ok || top.value !== cwd || realpathSync.native(cwd) !== cwd) throw Error("Start planning in the project checkout root");
  const host = { own, inventory: (home: string, bound?: string) => jobInventory(home, bound, deps.runner), revision, sessions: sessions.map(liveSession), sessionScope, planningSpec: spec };
  const value = await withSessionHost(host, () => dispatchLegacy(cwd, args.length ? args : ["context"], deps.runner, async () => {
    const [command] = args;
    if (command === "push" || command === "publish-docs" || (command === "resolve-docs" && args.includes("--push")))
      checkPublication(git, cwd, spec, command);
    if (mode === "support" || args.length) return run(args, cwd);
    if (spec && ["progress.md", "phases"].some(name => existsSync(join(cwd, "docs/specs", spec, name))))
      throw Error("Spec already exists. Resume it instead of creating it again.");
    const delegates = mode === "prep" ? personaBindings(cwd, deps.assets.root, false) : undefined;
    return [
      "Workflow: planning", "Follow " + mode + ".md" + (spec ? " for " + spec : "") + ".",
      planningBody(cwd, { mode, spec }), taxonomy(cwd, deps.assets.root),
      delegates?.ok ? delegates.value : "",
    ].filter(Boolean).join("\n\n");
  }));
  return { ok: true as const, value };
}
