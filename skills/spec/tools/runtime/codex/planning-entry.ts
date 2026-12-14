import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { sessionKey } from "../identity";
import { planningRefusal } from "../planning";
import { bindPlanningAuthor, runAuthorBridge, type AuthorDeps } from "./author-bridge";
import { inspectCandidate } from "./candidate";
import { runCodexEntry } from "./entry";
import { capturedIdea } from "./idea-request";
import { readEntry } from "./managed-entry-intent";
import { connectPickup } from "./pickup-native";
import { pendingPickup, pickupFile, serializePilotWrite } from "./pickup-state";
import type { PlanningPrompt } from "./planning-decisions";
import {
  cleanBase, commitPlanningFiles, creation, creationFiles, ideaPaths, intactPrep, promotion, unbriefedResearch, type Draft,
} from "./planning-entry-local";
import { prepAuthorReceipt } from "./prep-reservation";
import { preceding, present, presentation } from "./planning-presentation";
import { readBrief, revisedBrief } from "./planning-revision";
import { planningSelection } from "./planning-entry-native";
import { creationProposal } from "./planning-proposal";
import { localRunner } from "./planning-publication-git";
import { preservesParent, spinOff } from "./planning-spin-off";
import type { PlanningTransition } from "./planning-transition";
import { probeCodex } from "./probe";
import { connectReadOnly } from "./transport";

export type PlanningEntry = Pick<PlanningTransition, "cwd" | "legacyProjectDir" | "revision" | "spec"> & (
  | { action: "prep"; brief?: string }
  | { action: "research" }
  | { action: "propose" | "create"; files: readonly Draft[] }
);

const changed = { ok: false, reason: "Cannot verify the installed author, planning files or decisions. Preserve local work." } as const;

async function openEntry(input: PlanningEntry, host: AuthorDeps) {
  const { action, spec, cwd, revision, legacyProjectDir } = input;
  const fields = { prep: ["brief"], research: [], propose: ["files"], create: ["files"] };
  if (!Object.hasOwn(fields, action) || Object.keys(input).some(key =>
    !["action", "spec", "cwd", "revision", "legacyProjectDir", ...fields[action]].includes(key))
    || typeof spec !== "string" || !SPEC_NAME.test(spec) || cwd !== realpathSync(cwd) || legacyProjectDir !== realpathSync(legacyProjectDir)) return changed;
  const git = gitAt(cwd, host.runner);
  const base = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!base.ok || !fullCommit(base.value)) return changed;
  const transition: PlanningTransition = { spec, cwd, legacyProjectDir, revision, head: base.value,
    step: action === "create" ? "create" : "research" };
  const replies = action === "create" ? 2 : action === "research" || action === "propose" ? 1 : 0;
  const select = () => planningSelection(transition, host, "prep", replies);
  const selected = await select();
  if (!selected || (selected.researchOnly && action !== "research")) return changed;
  const { scope } = selected;
  const mode = action === "create" || action === "propose" ? "create" : "prep";
  const context = (command?: string[]) => runCodexEntry({
    cwd, legacyProjectDir, revision, request: { mode, name: spec }, command,
    fromPrep: mode === "create" ? scope.author.id : undefined,
  }, { ...host, checkPlanning: planningRefusal });
  const checked = await context();
  if (!checked.ok) return checked;
  const file = pickupFile(cwd, host.runner);
  if (pendingPickup(file) || !cleanBase(git, scope, base.value)) return changed;
  return { ok: true, transition, selected, select, mode, context, file, git } as const;
}

type Entry = Extract<Awaited<ReturnType<typeof openEntry>>, { ok: true }>;

function ideaPromotion(entry: Entry, host: AuthorDeps) {
  const { file, transition, selected, git } = entry;
  const { scope, endpoint, prior, turns } = selected;
  const { original, spec, author } = scope;
  const { head } = transition;
  const source = gitAt(original, host.runner);
  const { open, closed } = ideaPaths(spec);
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([sessionKey(author), prior[0] ?? turns[0]]), "hex");
  const marker = file + ".promotion-" + key;
  const token = crypto.randomUUID();
  let reserved = false;

  function current() {
    if (!capturedIdea(file, scope, { endpoint, prior, turn: turns[0]!, head, message: selected.message })
      || readEntry(marker) !== (reserved ? token : undefined)) return false;
    const base = source.out(["rev-parse", "--verify", "HEAD"]);
    return base.ok && fullCommit(base.value) && cleanBase(source, scope, base.value)
      && !existsSync(join(original, "docs/specs", spec)) && !existsSync(join(original, closed))
      && (!existsSync(join(original, open)) || git.out(["diff", "--quiet", base.value, head, "--", open]).ok)
      && !planningRefusal(transition, { kind: "local-pilot", mode: "prep", spec }, host.runner);
  }

  function reserveIdeaPromotion() {
    // An interrupted index update can leave HEAD at the approved capture.
    reserved = createExclusive(marker, token, token);
    return reserved;
  }
  return { current, reserveIdeaPromotion };
}

function prepSource(input: PlanningEntry, host: AuthorDeps, entry: Entry) {
  const { action, cwd, spec } = input;
  const { transition: { head }, selected, select } = entry;
  const { scope } = selected;
  const source = () => spinOff(scope, host.runner, head, selected.fresh);
  const seed = source();
  const receipt = prepAuthorReceipt(selected, host.runner, seed);
  const brief = "docs/specs/" + spec + "/product-brief.md";
  const missing = action === "prep" && !existsSync(join(cwd, brief));
  const snapshots = () => missing && selected.fresh && !seed ? unbriefedResearch(scope, host.runner, head) : undefined;
  const prior = snapshots();
  const idea = missing && input.brief !== undefined && !seed && !prior ? ideaPromotion(entry, host) : undefined;
  const canSaveBrief = () => !idea || idea.current();
  const current = async () => {
    try {
      return isDeepStrictEqual(selected, await select()) && isDeepStrictEqual(seed, source())
        && receipt === prepAuthorReceipt(selected, host.runner, seed)
        && isDeepStrictEqual(prior, snapshots()) && canSaveBrief();
    } catch { return false; }
  };
  return { brief, missing, seed, prior, canSaveBrief, current, idea };
}

function guardedWrites(entry: Entry, host: AuthorDeps, source: ReturnType<typeof prepSource>) {
  const { transition, selected, mode, context, file } = entry;
  const { cwd, spec, head } = transition;
  const { scope } = selected;
  const prompts: PlanningPrompt[] = [];
  const verify = async (staged: boolean) => {
    const doctor = staged && mode !== "prep";
    const read = await context(doctor ? ["doctor", spec] : undefined);
    if (!read.ok) return read;
    if (doctor && !/\n\ndoctor: (clean \(1 (spec|idea)\)|0 errors, )/.test(read.value)) return { ok: false, reason: read.value } as const;
    if (prompts.length) {
      const author = await bindPlanningAuthor(transition, prompts, host);
      if (!author.ok || author.value.endpoint !== selected.endpoint) return changed;
      const evidence = await author.value.deps.readUserDecisions();
      if (!evidence.ok || !isDeepStrictEqual(evidence.value.scope, scope)) return changed;
    }
    if (!await source.current() || file !== pickupFile(cwd, host.runner) || pendingPickup(file)) return changed;
    if (!staged && source.idea && !source.idea.reserveIdeaPromotion()) return changed;
    return read;
  };
  const commit = (edits: Parameters<typeof commitPlanningFiles>[3]) => serializePilotWrite(file, async () =>
    commitPlanningFiles(scope, host.runner, head, edits, verify));
  return { prompts, commit };
}

async function enter(input: PlanningEntry, host: AuthorDeps): Promise<Result<string>> {
  const entry = await openEntry(input, host);
  if (!entry.ok) return entry;
  const { selected, git, transition } = entry;
  const { scope } = selected;
  const { action, cwd, spec } = input;
  const source = prepSource(input, host, entry);
  const { brief, missing, seed, prior, canSaveBrief, current } = source;
  if (!canSaveBrief()) {
    if (!existsSync(join(cwd, ideaPaths(spec).open))) return changed;
    return { ok: false, reason: "Select the exact saved idea in this prep turn. Preserve it and follow resume-idea in --help before prep." };
  }
  const { commit, prompts } = guardedWrites(entry, host, source);
  let head = transition.head;
  const material = seed?.references ? seed.material : prior && ["Read and preserve the existing research", ...prior].join("\n");
  if (action === "prep" && missing && input.brief === undefined && material) {
    if ((seed && seed.source !== head) || !cleanBase(git, scope, head) || !await current()) return changed;
    return { ok: true, value: [
      "Read-only prep for " + spec + " at " + head + " in " + JSON.stringify(cwd) + ".",
      material.replace(/\n\nSource check [a-f0-9]{64}$/, ""),
      "Draft the brief in this session. Stop for approval before research or creation.",
    ].join("\n\n") };
  }
  if (action === "prep" && input.brief !== undefined) {
    if (!input.brief.trim()) return changed;
    const edits = !missing ? revisedBrief(git, selected, head, brief, input.brief, seed)
      : seed && (!seed.references || seed.source !== head) ? undefined
      : seed || prior ? [{ path: brief, text: input.brief + (seed?.references ?? "") }]
      : promotion(scope, input.brief, host.now().slice(0, 10));
    if (!edits) return changed;
    const promoted = await commit(edits);
    if (!promoted.ok) return promoted;
    head = promoted.value;
  }
  return decide(input, host, entry, { brief, head, seed, current, commit, prompts });
}

type Decisions = ReturnType<typeof guardedWrites> & Pick<ReturnType<typeof prepSource>, "brief" | "seed" | "current"> & { head: string };

async function decide(input: PlanningEntry, host: AuthorDeps, entry: Entry,
  decisions: Decisions): Promise<Result<string>> {
  const { action, spec } = input;
  const { git, transition, selected } = entry;
  const { scope, turns } = selected;
  const { head, seed, current, commit, prompts } = decisions;
  const savedBrief = readBrief(entry, decisions);
  if (!savedBrief) return changed;
  const { research, saved } = savedBrief;
  if (action === "prep") {
    if (!await current() || !cleanBase(git, scope, head)) return changed;
    const question = present(scope, research);
    return question ? { ok: true, value: question } : changed;
  }
  if (!presentation(scope, research)) return changed;
  const after = action === "propose" && selected.revisions.create;
  prompts.push({ ...research, turn: turns[1]!, ...(after && after.length && { after }) });
  const authorize = () => runAuthorBridge({ action: "verify", transition, prompts }, host);
  if (action === "research") {
    const approved = await authorize();
    return approved.ok && !await current() ? changed : approved;
  }
  if (!intactPrep(git, spec, saved.value, head))
    return { ok: false, reason: "Prep changed since the saved brief. Preserve the original decisions and research. Add new waves separately." };
  const draft = creationFiles(spec, input.files);
  if (!draft || (seed && !preservesParent(seed, draft))) return changed;
  const edits = creation(scope, draft);
  if (!edits) return { ok: false, reason: "Invalid file plan. Keep the approved fields and check the complete draft against create.md before proposing." };
  const proposal = creationProposal(draft);
  const create = { step: "create", ...preceding(selected.revisions, "create"), questionTurn: turns[1]!, proposal, subject: head } as const;
  if (action === "propose") {
    const approved = await authorize();
    if (!approved.ok) return approved;
    if (!await current()) return changed;
    const question = present(scope, create);
    return question ? { ok: true, value: question } : changed;
  }
  if (!presentation(scope, create)) return changed;
  prompts.push({ ...create, turn: turns[2]! });
  const approved = await authorize();
  if (!approved.ok) return approved;
  const committed = await commit(edits);
  return committed.ok ? { ok: true, value: "Created locally at " + committed.value + ". Independent review and publication pending." } : committed;
}

export async function runPlanningEntry(input: PlanningEntry, deps?: AuthorDeps): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (deps) return await enter(request, { ...deps, runner: localRunner(deps.runner) });
    if (request.cwd !== realpathSync.native(process.cwd())) return changed;
    const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
    if (!assets.ok) return assets;
    const now = () => new Date().toISOString();
    return await enter(request, {
      env: process.env, assets: assets.value, runner: localRunner(systemRunner), connectAuthor: connectPickup, now,
      observe: query => probeCodex(query, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: now() }),
    });
  } catch { return changed; }
}
