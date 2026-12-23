import { ownerPending } from "./decisions";
import { activeGrant, storedGrant, witnessed } from "./run-authority";
import { reviewFacts } from "./wait-pr";
import { sharedWatch } from "./wait-shared";
import { openUpkeep, type OpenUpkeep, type Upkeep } from "../sync/keep-current";
import type { Result } from "../core/result";
import { crewFilesStamp } from "./file-stamps";
import { workerFacts, watchedNow } from "./watched-workers";
import type { CodexReading } from "./worker-facts";
import { basename } from "node:path";
import { hostname } from "node:os";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { probeProcess } from "../core/pid-file";
import type { AsyncRunner, Runner } from "../core/run";
import { decisionScope, restoredScope, saveScope, type DecisionInputs } from "./wait-scope";
import type { CrewScope } from "./scope";
import { activeEdit } from "../workspaces/edit-marker";
import { runIdentity } from "./background-admission";
import { listRunFiles, type CrewDeps, type RunFileStore } from "./deps";
import { controllerToken, parseRunFile, type LaunchedEntry } from "./run-state";
import { boardFacts } from "./wait-board";
import { localFacts, watchedSpecs, type Project } from "./wait-local";
import type { Watch } from "./wait-loop";
import { digest } from "../core/digest";
import { changeReason, handledChanges, withHandledChanges, type Facts } from "./wait-state";

function projectOf(store: RunFileStore, runner: Runner, text: string, bound?: Project["identity"]): Project {
  const identity = bound ?? runIdentity(store, text, hostname());
  if (!identity) throw Error("unverified crew generation");
  const run = parseRunFile(text);
  return { identity, run, runner, specs: watchedSpecs(run) };
}

function put(saved: Facts, prefix: string, facts: Facts) {
  for (const [key, value] of facts) saved.set(prefix + key, value);
}

function group(saved: Facts, prefix: string) {
  const facts: Facts = new Map();
  for (const [key, value] of saved) if (key.startsWith(prefix)) facts.set(key.slice(prefix.length), value);
  return facts;
}

export function handledReviews(store: RunFileStore, text: string) {
  const run = runIdentity(store, text, hostname());
  if (!run) return [];
  return [...group(handledChanges(text, run.generation), "review ")].sort();
}

const EDIT = "edit ";
// When the tick had read everything it decided from.
const SAMPLED = "sampled";

export function withPendingEdits(store: RunFileStore, text: string, edits: Facts) {
  const identity = runIdentity(store, text, hostname());
  if (!identity) return;
  const saved = handledChanges(text, identity.generation);
  put(saved, EDIT, edits);
  return withHandledChanges(text, identity.generation, saved);
}

export function sampleDecision(store: RunFileStore, deps: CrewDeps, text: string, codex: readonly CodexReading[],
  world: DecisionInputs, scope: CrewScope, recovered: readonly LaunchedEntry[]) {
  try {
    const project = projectOf(store, deps.runner, text);
    const { run, identity } = project;
    const watch = decisionScope(run, watchedSpecs(run), world, scope);
    project.specs = watch.specs;
    const entries = run.launched.filter(({ id }) => !recovered.some(e => e.id === id));
    const workers = watchedNow(deps, { ...identity, entries }, codex);
    const saved = workerFacts(workers);
    saveScope(saved, watch);
    saved.set("controller", controllerToken(text));
    saved.set(SAMPLED, String(deps.now().getTime()));
    for (const entry of entries) saved.set("launch " + entry.id, digest(entry));
    const claims = world.claimSample;
    const local = claims?.local ?? world.claims.filter(row => row.status !== "remote").map(row => row.claim);
    put(saved, "local ", localFacts(project, workers, text, local));
    if (world.plans) put(saved, "board ", boardFacts(world.plans.published ?? world.plans, watch));
    if (world.prFailure && (group(handledChanges(text, identity.generation), "review ").size ||
      [...watch.specs].some(name => world.plans?.prs(name)?.some(pr => pr.state === "open" || pr.state === "green"))))
      throw Error(world.prFailure);
    put(saved, "review ", reviewFacts(world, watch.specs));
    if (claims && !claims.remote) throw Error("origin claims unavailable");
    for (const { claim, sha } of claims?.remote ?? []) {
      if (watch.specs.has(claim.spec)) saved.set("remote " + claim.spec + " " + claim.phase + " remote ownership", sha);
    }
    return (edits: Facts) => {
      put(saved, EDIT, edits);
      return withHandledChanges(text, identity.generation, saved);
    };
  } catch (error) {
    return () => { throw error; };
  }
}

export function upkeepFor({ runner, asyncRunner = asyncOf(runner), upkeep = openUpkeep }: WaitRunners, root: string): Result<Upkeep> {
  return upkeep(root, runner, asyncRunner);
}

export function watchProject(store: RunFileStore, runner: Runner, text: string, ids: string[], upkeep: Result<Upkeep>, bound?: Project["identity"]): Watch {
  const project = projectOf(store, runner, text, bound);
  const { identity, run } = project;
  const handled = handledChanges(text, identity.generation);
  const scope = restoredScope(run, watchedSpecs(run), handled);
  project.specs = scope.specs;
  const shared = sharedWatch(upkeep, scope, { at: Number(handled.get(SAMPLED)) || Date.now(),
    board: group(handled, "board "), claims: group(handled, "remote "), reviews: group(handled, "review ") });
  const edits = group(handled, EDIT);
  const previous = group(handled, "local ");
  const entries = run.launched.filter(e => ids.includes(e.id));
  let first = true;
  for (const entry of entries) if (handled.get("launch " + entry.id) !== digest(entry)) handled.delete(entry.id);
  return {
    handled,
    grant: storedGrant(text)?.id,
    watched: { ...identity, entries },
    stamp: () => crewFilesStamp(identity.repository, identity.run, scope.specs) + "\n" + shared.stamp(),
    local(workers) {
      if (handled.has("controller") && handled.get("controller") !== controllerToken(text)) return "Crew controller changed";
      if (store.read() !== text) return "Crew run changed";
      for (const [name, fingerprint] of edits) {
        if (activeEdit(stateDirIn(identity.repository), name)?.fingerprint !== fingerprint) return "Board edit changed";
      }
      const facts = localFacts(project, workers, text);
      if (facts.has("Closing worker")) return "Interrupted worker close-out";
      // Refill appends new launches after the checked tick. Their initial receipts are expected.
      if (first) for (const entry of entries) {
        const key = entry.id + " assignment";
        const assignment = facts.get(key);
        if (assignment && !handled.has("launch " + entry.id)) previous.set(key, assignment);
      }
      first = false;
      return changeReason(previous, facts) ?? shared.change();
    },
    remote: shared.sync,
  };
}

function ownerWatch(store: RunFileStore, text: string): Watch | undefined {
  const grant = storedGrant(text);
  if (grant?.stage !== "routine" || !activeGrant(text, grant.binding) || !witnessed(store.path, text)) return;
  const { repository, revision } = grant.binding;
  return {
    routine: { revision }, handled: new Map(),
    stamp: () => crewFilesStamp(repository, basename(store.path), new Set()),
    remote: () => undefined,
    local() {
      const next = store.read();
      if (!next || activeGrant(next, grant.binding)?.id !== grant.id) return "Crew run changed";
      if (ownerPending(next)) return "Pending crew decisions. Run the normal tick to review them.";
    },
  };
}

interface WaitRunners {
  runner: Runner;
  asyncRunner?: AsyncRunner;
  upkeep?: OpenUpkeep;
}

const asyncOf = (runner: Runner): AsyncRunner => ({ run: async (...args) => runner.run(...args) });

export async function withProjectWait(root: string, runners: WaitRunners, own: string | undefined, ids: string[],
  wait: (watch: Watch) => Promise<string>, tokenSeen?: string, scope?: { spec?: string }) {
  const { runner } = runners;
  const list = listRunFiles(root, runner);
  if (!list.ok) return "Observation unavailable · " + list.reason;
  const matches = list.value.flatMap(({ store, spec }) => {
    if (scope && scope.spec !== spec) return [];
    const text = store.read();
    if (!text) return [];
    const run = parseRunFile(text);
    if (run.handedOff || ((tokenSeen !== undefined || run.transferred) && controllerToken(text) !== tokenSeen)) return [];
    if (!own || run.overseer !== own) return [];
    const routine = tokenSeen ? ownerWatch(store, text) : undefined;
    return routine || ids.every(id => run.launched.some(e => e.id === id)) ? [{ store, text, routine }] : [];
  });
  const match = matches[0];
  if (!match || matches.length !== 1) return "Observation unavailable · verify the overseer and watched assignments";
  const store = { ...match.store, projectDir: root };
  const identity = runIdentity(store, match.text, hostname());
  if (!identity) return "Observation unavailable · unverified run";
  if (!ids.length && !match.routine) {
    const run = parseRunFile(match.text);
    const saved = handledChanges(match.text, identity.generation);
    if (!tokenSeen || run.state !== "running" || run.launched.length || (saved.get("controller") !== tokenSeen && !group(saved, EDIT).size))
      return "Observation unavailable · no verified tick for an empty crew";
  }
  const path = stateDirIn(identity.repository, "wait-" + digest(own));
  const prior = readIfPresent(path);
  const token = String(process.pid);
  if ((prior && (!/^[1-9]\d*$/.test(prior) || probeProcess(Number(prior)) !== "gone")) || !changeIfUnchanged(path, prior, token)) return "crew wait: already waiting for this overseer";
  const upkeep: Result<Upkeep> = match.routine ? { ok: false, reason: "the coordinator does it" } : upkeepFor(runners, root);
  try {
    const result = await wait(match.routine ?? watchProject(store, runner, match.text, ids, upkeep));
    const latest = store.read();
    return !latest || controllerToken(latest) !== controllerToken(match.text) ? "Crew controller changed. Observe again." : result;
  } finally {
    if (upkeep.ok) upkeep.value.close();
    removeIfUnchanged(path, token);
  }
}
