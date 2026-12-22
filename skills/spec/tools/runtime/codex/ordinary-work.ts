import { jobInventory } from "../claude/job-inventory";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { SessionRef } from "../sessions";
import { normalizePhaseHint } from "../../context/request";
import { samePhase } from "../../core/phase-title";
import { checkoutPaths, gitAt, stateDirIn } from "../../core/git";
import { ownershipCheck } from "../../crew/ownership-check";
import { independent } from "../../crew/independent";
import { readReservations } from "../../crew/machine-participants";
import { readClaimDocuments } from "../../claims/read-documents";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { reservationOf } from "../../crew/reservations-document";
import { run } from "../../dispatch";
import { SPEC_NAME } from "../../launch/title";
import { ghClient } from "../../pr/gh";
import { parsePrNumber } from "../../pr/resolve";
import { revisionScope } from "../../plan/revision/scope";
import { loadWorkspaces } from "../../workspaces/list";
import { withSessionHost } from "../crew-host";
import { sameSession } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import { codexIdentity, type CodexEntryDeps } from "./entry";
import type { OrdinaryRequest } from "./invocation";
import { liveSession } from "./native-crew";
import { ordinaryContext, ordinarySelection } from "./ordinary-context";
import { ordinaryCrew } from "./ordinary-crew";
import { launchReview } from "./ordinary-review";
import { missingCaller } from "./probe";
import { commandSessions } from "./verify-session";

const invalid = "Command outside the requested spec and operation";

function assigned(common: string, cwd: string, own: SessionRef) {
  const workers = readReservations(common);
  if (!workers) throw Error("Cannot verify existing work. Preserve assignments.");
  return workers.some(row => {
    const session = "handle" in row ? row.handle.session : row.session;
    if (independent(row)) {
      if (session && sameSession(session, own) && row.reservation.cwd === cwd) return false;
      if (row.reservation.cwd === cwd || (session && sameSession(session, own))) throw Error(invalid);
      return false;
    }
    return (session && sameSession(session, own)) || reservationOf(row).cwd === cwd;
  });
}

function handoffArgs({ mode, positionals }: OrdinaryRequest, hint?: string) {
  const [command, action] = positionals;
  if (mode === "handoff" && command === "claim" && action === "release" && positionals.length === 3 && hint)
    return [...positionals, normalizePhaseHint(hint)];
  return positionals;
}

function scoped(input: OrdinaryRequest, spec: string) {
  const { mode, positionals: args, words } = input;
  const [cmd, action, name, phase] = args;
  const target = words.length > 1 ? normalizePhaseHint(words.slice(1).join(" ")) : undefined;
  const key = mode === "babysit" ? "pr-" + words[1] : target;
  if (!args.length) return true;
  switch (cmd) {
    case "launch": return mode === "review" && words.length === 1 && action === "review" && name === spec;
    case "plan": return revisionScope(mode, words, args);
    case "context": return name === spec && (action === mode || action === "status" ||
      (action === "execute" && ["handoff", "update", "review"].includes(mode))) && (!target || !phase || phase === target);
    case "settings": case "gates": case "graph": case "ready": case "playbooks": case "doctor":
    case "lessons": return true;
    case "claim": return action === "list" || (mode === "handoff" && action === "release" && name === spec && !key && args.length === 3) ||
      (mode !== "review" && name === spec && !!phase &&
      (action === "take" || action === "release") && (!key || key === "next" || phase === key) && args.length === 4);
    case "phase": return name === spec && mode !== "babysit" && (!target || target === "next" || target === phase) &&
      (mode !== "execute" || ["note", "tick", "unpark", "park"].includes(action ?? ""));
    case "trees": return (action === "prune" && name === "--auto" && phase === "--spec" && args[4] === spec && args.length === 5
      && (mode === "execute" || mode === "handoff")) || action === "place" && mode === "execute" && name === spec && !!phase &&
      (!target || target === "next" || phase === target);
    case "session": return (action === "end" && args.length === 2) || (action === "register" && name === mode && phase === spec);
    case "record": return action === "status" || action === "sync";
    case "question": return action === "list" || name === spec;
    case "sync-main": case "push": return args.length === 1;
    case "publish-docs": case "resolve-docs": case "close-check": case "merge-back": return action === spec;
    case "join": return action === spec && (args.length === 2 || (name === "--tidy" && args.length === 3));
    case "spec-status": return action === spec;
    case "pr":
      if (action === "status" || action === "log" || action === "wait") return true;
      if (action === "open") return name === spec && (mode === "execute" || (mode === "babysit" && phase === words[1]));
      return mode === "babysit" && !!name && !!parsePrNumber(name) &&
        (action === "hold" || action === "rerun" || (action === "merge" && !words.includes("hold") && !args.includes("--now")));
    default: return false;
  }
}

export async function ordinaryWork(input: OrdinaryRequest, cwd: string, deps: CodexEntryDeps) {
  const { words, mode, positionals } = input;
  const spec = words[0];
  if (!["execute", "review", "update", "handoff", "babysit"].includes(mode)) throw Error(invalid);
  if (mode === "babysit" && (!words[1] || words.length > 3 || (words[2] && words[2] !== "hold"))) throw Error("Specify the PR group and optional hold");
  const identity = codexIdentity(input.revision, deps);
  if (!identity.ok) return identity;
  const own = identity.value;
  if (!existsSync(join(cwd, ".git"))) throw Error("Spec work requires a Git checkout root");
  const git = gitAt(cwd, deps.runner);
  const paths = checkoutPaths(git);
  if (!paths || paths.top !== cwd || realpathSync.native(cwd) !== cwd) throw Error("Use the project checkout root");
  const repository = realpathSync.native(paths.common);
  if (assigned(repository, cwd, own)) return ordinaryCrew(input, cwd, deps);
  const selected = ordinarySelection(input, cwd);
  if ((selected.name && !SPEC_NAME.test(selected.name)) || (!selected.name && mode !== "execute")) throw Error(invalid);
  if (!positionals.length) return ordinaryContext(input, cwd, deps.assets.root, deps.runner, own, selected);
  if (!spec || !selected.name) throw Error(invalid);
  const args = handoffArgs(input, selected.hint);
  if (!scoped({ ...input, positionals: args }, spec)) throw Error(invalid);
  if (args[0] === "trees" && args[1] === "prune") args.splice(3, 0, "--wait");
  const workspaces = loadWorkspaces(git);
  const main = workspaces.ok && workspaces.value.find(t => t.isMain);
  if (!main) throw Error("Cannot verify the original checkout");
  const observed = await commandSessions(args, cwd, own, deps, main.path);
  if (!observed.ok) {
    if (mode === "review" && args[0] === "sync-main" && observed.reason === missingCaller) throw Error(observed.reason +
      ". Review blocked. Standalone codex exec cannot verify a live caller. Return to the author for the native launch review " + spec + " command.");
    return observed;
  }
  const { sessions, sessionScope } = observed.value;
  const actor = sessions.find(s => sameSession(s.ref, own));
  if (!actor || actor.parent || actor.status !== "busy" || actor.attention) throw Error("An active Codex root session is required");
  const checkPhase = phaseGuard(repository, cwd, own, spec, words.slice(1));
  const host = { own, inventory: (home: string, bound?: string) => jobInventory(home, bound, deps.runner), revision: input.revision, sessions: sessions.map(liveSession), sessionScope, checkPhase,
    ...(mode === "review" && { reviewSpec: spec }) };
  if (mode === "review" && args[0] === "context" && args[1] === "review")
    return withSessionHost(host, () => ordinaryContext(input, cwd, deps.assets.root, deps.runner, own));
  const closed = ownershipCheck(cwd, args, own, { runner: deps.runner });
  const value = await withSessionHost(host, () => dispatchLegacy(cwd, args, deps.runner, () => {
    if (args[0] === "launch") {
      if (actor.nonRoot || actor.cwd !== cwd) throw Error("Launch review from the original project session");
      return launchReview(cwd, repository, own.id, spec, args.slice(3), observed.value.endpoint, deps);
    }
    if (args[0] === "phase" && args[1] !== "park" && args[1] !== "unpark") checkPhase(spec, args[3]);
    if (args[0] === "pr" && args[2] && !["status", "wait", "log"].includes(args[1] ?? "")) {
      const number = parsePrNumber(args[2]);
      if (number !== undefined) {
        const pr = ghClient(cwd, deps.runner).prView(number);
        const head = git.out(["rev-parse", "HEAD"]), branch = git.out(["branch", "--show-current"]);
        if (!head.ok || !branch.ok || !pr.ok || pr.value.headRefName !== branch.value || pr.value.headRefOid !== head.value)
          throw Error("PR does not match this checkout");
      }
    }
    return run(args, cwd);
  }, { refusal: dir => closed(dir) ?? (assigned(repository, cwd, own) ? "Crew assignment changed. Recheck the assigned work." : undefined) }));
  return { ok: true as const, value };
}

function phaseGuard(repository: string, cwd: string, own: SessionRef, spec: string, hint: string[]) {
  const target = normalizePhaseHint(hint.join(" "));
  return (name: string, phase: string | undefined) => {
    const id = phase && normalizePhaseHint(phase);
    if (name !== spec || (target && target !== "next" && (!id || !samePhase(target, id)))) throw Error(invalid);
    if (!id) return;
    const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
    if (!claims.ok) throw Error(claims.reason);
    for (const { claim } of claims.value) {
      if (claim.spec === spec && samePhase(claim.phase, id) && (!sameSession(claim.ref, own) || claim.workspace !== cwd))
        throw Error("This phase belongs to another session or checkout.");
    }
  };
}
