import { fullCommit } from "../../core/commit";
import { resolveSpec } from "../../core/spec-folders";
import type { RecordHistory } from "../../record/confirmed";
import { isPlainObject } from "../../record/document";
import type { Saved } from "../../publish/revision";
import { planning } from "../intents";
import { phaseDocPath, specDocPath } from "../kinds";
import { readPlansAt } from "../read-plans";
import { writtenProse } from "../record-plan";
import { recordWorld, signedChange, type RecordWorld } from "../record-send";
import type { PhaseDeps } from "../phase-writer";
import { readRevision, savedRevisionPlan, type RevisionSeen, type SavedRevision } from "./saved-revision";
import type { Step } from "./steps";
import { readPhaseDoc } from "../docs/phase-doc";
import { newlyCovered, type SpecRequests } from "../requested";
import { requestsOf } from "../requested-guide";

interface Approved { revision: SavedRevision; base: string; affected: unknown }

const saved = (line: string): Saved => ({ saved: true, line: "plan: " + line });
const refused = (reason: string): Saved => ({ saved: false, line: "plan: " + reason });

// The board of this computer can move between the look for an earlier landing and the save.
const TRIES = 5;

// Saves an approved revision of plans on the board, once however often it is asked for. It applies to the board as people
// here see it now, and leaves in the background.
export async function saveRevisionHere(root: string, preview: Record<string, unknown>, also: string[], request: string, history: RecordHistory, deps: PhaseDeps): Promise<Saved> {
  const approved = approvedIn(preview, also, request), world = recordWorld(root, deps);
  if (!approved) return refused("refused, nothing saved. The preview can't be read. Preview the changes again.");
  if (!world.changes || world.identityProblem) return refused("refused, nothing saved. " + (world.identityProblem ?? "This repo has no origin; the board's record lives there."));
  for (let n = 0; n < TRIES; n++) {
    const { record } = readPlansAt(root, deps, deps.now()), tip = record.kind === "read" && record.view.tip.kind === "at" ? record.view.tip.sha : undefined;
    if (tip === undefined) return refused("refused, nothing saved. The board can't be read here now.");
    const landed = landedAt(history, approved, tip);
    if (!landed.ok) return refused(landed.reason + ". Nothing was saved now. Keep this preview and try again.");
    if (landed.commit) return saved("already on the board at " + landed.commit);
    let seen: RevisionSeen | undefined;
    const outcome = await save(world, withRequests(root, approved, deps), tip, each => (seen = each));
    switch (outcome.kind) {
      case "moved": continue;
      case "waits": return saved(["already saved here. GitHub gets it in the background.", ...files(root, approved, deps)].join("\n"));
      case "displaced": return refused(`not saved. The board had no place for this revision: ${outcome.reason}. \`record status\` shows all of it. Preview the changes again.`);
      case "saved": return saved(["saved. The board has it here, GitHub gets it in the background.", ...(seen?.left ?? []).map(({ text }) => `Left out: ${text}.`), ...files(root, approved, deps)].join("\n"));
      case "unchanged": return saved("nothing to change, the board says this already");
      case "invalid": return refused("refused, nothing saved. " + outcome.problems.join("; "));
      case "conflict": return refused(`refused, nothing saved. ${outcome.path} changed. Preview the changes again.`);
      case "refused": return refused(`refused, nothing saved. ${outcome.reason}. Preview the changes again.`);
    }
  }
  return refused("not saved. The board moved each time. Try again with the same preview.");
}

function approvedIn({ spec, draft, steps, filePlans, base, affected }: Record<string, unknown>, also: string[], request: string): Approved | undefined {
  const order = isPlainObject(draft) ? draft.preferredOrder : undefined;
  const revision = readRevision({ spec, also, steps, ...(order !== undefined && { order }), request, filePlans });
  return revision && typeof base === "string" && fullCommit(base) ? { revision, base, affected } : undefined;
}

// The request marks the change in the board's history.
function landedAt(history: RecordHistory, { revision: { spec, also, request }, base }: Approved, tip: string): { ok: true; commit?: string } | { ok: false; reason: string } {
  if (tip === base) return { ok: true };
  for (const name of [spec, ...also]) {
    const versions = history.versions(specDocPath(name), base, tip);
    if (!versions.ok || versions.value === "replaced") return { ok: false, reason: versions.ok ? "Revision history unconfirmed" : versions.reason };
    const commit = versions.value.find(({ marker }) => marker === request)?.commit;
    if (commit) return { ok: true, commit };
  }
  return { ok: true };
}

async function save(world: RecordWorld, { revision, base, affected }: Approved, seenOn: string, see: (seen: RevisionSeen) => void) {
  const change = signedChange(world, revision.requested ? "reviseCovered" : "revise", { ...revision, steps: revision.steps.map(unconditional) });
  const docs = Object.fromEntries((Array.isArray(affected) ? affected : []).flatMap(row => isPlainObject(row) && row.before ? [[phaseDocPath(String(row.spec), String(row.phase)), row.before]] : []));
  const outcome = world.changes!.saveOnce(change.change, savedRevisionPlan(revision, see), planning, { settles: change.settles, marker: revision.request, madeOn: { tip: base, docs } }, seenOn);
  if (outcome.kind === "saved") await outcome.send?.();
  return outcome;
}

// By the guides as they are now: they can have changed since the preview. What it was reviewed to add stays a part of it.
function withRequests(root: string, { revision, affected, ...approved }: Approved, deps: PhaseDeps): Approved {
  const rows = Array.isArray(affected) ? affected.filter(isPlainObject) : [];
  const requested = [revision.spec, ...revision.also].flatMap((spec): SpecRequests[] => {
    const folder = resolveSpec(root, spec), requests = typeof folder === "string" ? {} : requestsOf(root, folder, deps.runner);
    const phases = (side: "before" | "after") => rows.flatMap(row => row.spec === spec ? readPhaseDoc(row[side]).doc ?? [] : []);
    return Object.keys(requests).length ? [{ spec, requests, promised: newlyCovered(requests, phases("before"), phases("after")) }] : [];
  });
  return { ...approved, affected, revision: requested.length ? { ...revision, requested } : revision };
}

// Whoever asks reads the words of a task before they replace them. On the way what arrives last counts.
function unconditional(step: Step): Step {
  const { changeTask } = step.change;
  if (!isPlainObject(changeTask)) return step;
  const { ifText: _seen, ...task } = changeTask;
  return { ...step, change: { changeTask: task } };
}

// Also when it was saved already: the command can have ended before it wrote them.
function files(root: string, { revision: { spec, also, steps } }: Approved, deps: PhaseDeps): string[] {
  const places = steps.flatMap(({ phases = [] }) => phases);
  if (!places.length) return [];
  const plans = readPlansAt(root, deps, deps.now());
  return [spec, ...also].flatMap(name => {
    const folder = resolveSpec(root, name);
    const added = plans.joined(name)?.phases.filter(phase => places.some(({ id, file }) => phase.id === id && phase.file === file)) ?? [];
    return typeof folder === "string" ? [] : writtenProse(folder, added);
  });
}
