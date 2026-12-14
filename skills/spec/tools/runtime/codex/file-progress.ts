import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { formatTickedItem } from "../../core/checkbox";
import { isRecord } from "../../core/frontmatter";
import { isGateItem } from "../../core/gate";
import type { Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { allTasksDone, entryTaskCount } from "../../core/phase-entry";
import { resolveSpec } from "../../core/spec-folders";
import { loadSpecStateFromFiles } from "../../core/spec-state";
import { terminalWord } from "../../launch/request";
import { locateOpenItem } from "../../phases/locate";
import { tickPhaseLine } from "../../phases/progress-lines";
import { checkEvidence, planTick } from "../../phases/tick";
import type { editProof, EntryReceipt } from "./entry-success";
import { readEntry } from "./managed-entry-intent";

interface Tick {
  selector: string;
  item: string;
  evidence: string;
  turn: string;
  approval: string;
}
export interface ProgressHistory {
  phase: string;
  overview: string;
  revisions: string[];
}

const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const text = (value: unknown): value is string => typeof value === "string" && terminalWord(value) && value.trim() === value;
const interrupted = { ok: false, reason: "Preserve the local files and reconcile the recorded task edit before continuing." } as const;

function committed(git: Git, head: string, path: string) {
  const file = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", head, "--", path]);
  if (!file.ok || !file.value.startsWith("100644 blob ")) return;
  const bytes = git.run(["--no-replace-objects", "show", head + ":" + path]);
  if (!bytes.code && !bytes.stderr && !bytes.stdout.includes("\uFFFD")) return bytes.stdout;
}

function current(path: string) {
  if (!lstatSync(path).isFile() || realpathSync(path) !== path) throw Error("unverified progress path");
  return readFileSync(path, "utf8");
}

export function progressRevision(git: Git, sha: string, history: ProgressHistory) {
  const phase = committed(git, sha, history.phase);
  const overview = committed(git, sha, history.overview);
  return phase && overview ? history.revisions.indexOf(hash([phase, overview])) : -1;
}

function singleTick(entry: string, progress: string, pointer: string, code: boolean, tick: Pick<Tick, "selector" | "item" | "evidence">) {
  const { selector, item, evidence } = tick;
  if (!text(selector) || !text(item) || !text(evidence) || isGateItem(item)
    || checkEvidence({ id: pointer, code }, item, evidence)) return;
  const location = locateOpenItem(entry, selector);
  if (location.kind !== "found" || location.text !== item || (selector !== item && !/^#[1-9]\d*$/.test(selector))) return;
  const lines = entry.split("\n");
  lines[location.line] = formatTickedItem(lines[location.line]!, evidence);
  const next = lines.join("\n");
  const complete = allTasksDone(entryTaskCount(next));
  return { entry: next, overview: complete ? tickPhaseLine(progress, pointer) : progress, complete };
}

export function fileProgress(git: Git, cwd: string, target: PickupTarget, marker: string, receipt: EntryReceipt) {
  const folder = resolveSpec(cwd, target.spec);
  if (typeof folder === "string" || realpathSync(folder.dir) !== folder.dir) return;
  const state = loadSpecStateFromFiles(folder);
  const phase = state.phases.find(row => row.id === target.phase);
  if (!phase?.entry || phase.liveTasks || state.phases.filter(row => row.pointer === phase.pointer).length !== 1) return;
  const file = join(folder.dir, phase.pointer);
  const progress = join(folder.dir, "progress.md");
  if (relative(folder.dir, file) !== phase.pointer || !phase.pointer.startsWith("phases/")) return;
  const history: ProgressHistory = { phase: relative(cwd, file), overview: relative(cwd, progress), revisions: [] };
  const original = committed(git, target.head, history.phase);
  const overview = committed(git, target.head, history.overview);
  if (!original || !overview) return;
  const proof = marker + ".ticks";
  const before = readEntry(proof);
  const saved = before === undefined ? undefined : parseJson(before);
  const steps: Tick[] = [];
  const serialize = (ticks: Tick[]) => JSON.stringify({ schema: 1, binding: hash([receipt, target.head, phase.pointer, ticks]), ticks });
  let expected = { entry: original, overview, complete: false };
  if (before !== undefined) {
    if (!isRecord(saved) || !Array.isArray(saved.ticks) || !saved.ticks.length) return;
    for (const item of saved.ticks) {
      if (!isRecord(item) || expected.complete || !text(item.selector) || !text(item.item) || !text(item.evidence)
        || !text(item.turn) || !text(item.approval) || !/^[a-f0-9]{64}$/.test(item.approval)
        || steps.some(t => t.turn === item.turn && t.selector === item.selector)) return;
      const tick = { selector: item.selector, item: item.item, evidence: item.evidence, turn: item.turn, approval: item.approval };
      const next = singleTick(expected.entry, expected.overview, phase.pointer, phase.code, tick);
      if (!next) return;
      steps.push(tick);
      history.revisions.push(hash([next.entry, next.overview]));
      expected = next;
    }
    if (before !== serialize(steps)) return;
  }
  const valid = () => readEntry(proof) === before && current(file) === expected.entry && current(progress) === expected.overview;
  if (phase.done !== expected.complete || phase.entry !== expected.entry || !valid()) return;
  return {
    valid, original, history: steps.length ? history : undefined, complete: expected.complete, pointer: phase.pointer, code: phase.code,
    authorize(entry: NonNullable<ReturnType<typeof editProof>>) {
      return { ...entry, matchesPickup(pointer: string, text: string, previous?: string) {
        return valid() && pointer === phase.pointer && text === expected.entry && entry.matchesPickup(pointer, original, previous);
      } };
    },
    plan(selector: string, evidence: string) {
      if (!valid() || expected.complete) return;
      const planned = planTick(folder, { phase: target.phase, selector, evidence });
      if (planned.plan.kind !== "ok" || planned.phaseId !== target.phase || !planned.item) return;
      const item = planned.item;
      const edit = { selector, item, evidence };
      const next = singleTick(expected.entry, expected.overview, phase.pointer, phase.code, edit);
      if (!next || !isDeepStrictEqual(planned.plan.edits, [{ file, text: next.entry },
        ...(next.complete ? [{ file: progress, text: next.overview }] : [])])) return;
      return { item, complete: next.complete, version: hash([before, expected, next]),
        apply(turn: string, approval: string) {
          const record = serialize([...steps, { ...edit, turn, approval }]);
          if (!valid() || steps.some(t => t.turn === turn && t.selector === selector) || !changeIfUnchanged(proof, before, record)
            || !changeIfUnchanged(file, expected.entry, next.entry)
            || (next.complete && !changeIfUnchanged(progress, expected.overview, next.overview))
            || readEntry(proof) !== record || current(file) !== next.entry || current(progress) !== next.overview) return interrupted;
          return { ok: true, value: true } as const;
        },
      };
    },
  };
}
