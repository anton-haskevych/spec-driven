import { isDeepStrictEqual } from "node:util";
import { specCardSeed } from "../../cards/spec-card";
import { isPrGroup } from "../../claims/pr-claim";
import { newSpecPlan } from "../../commands/join";
import { pinnedPlan } from "../../commands/managed-plan-edit";
import { idList, parseCodeFlag, parseFlags } from "../../commands/phase/args";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { fullCommit } from "../../core/commit";
import { isRecord, parseFrontmatter } from "../../core/frontmatter";
import { isGateKind } from "../../core/gate";
import { isOffered } from "../../core/people";
import { isoTimestamp } from "../../core/schedule";
import { readFocusFields, readShipField } from "../../core/spec-meta";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { parseItemAssignments } from "../../phases/move-items";
import { specPlanProblems } from "../../plan/docs/spec-plan";
import { validateRecordDoc } from "../../plan/kinds";
import type { AddIntent } from "../../plan/ops/add";
import { fieldPlan, type FieldIntent } from "../../plan/ops/field";
import type { MoveIntent } from "../../plan/ops/move";
import type { SetIntent } from "../../plan/ops/set";
import type { SplitIntent } from "../../plan/ops/split";
import type { TaskIntent } from "../../plan/ops/task";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { specFieldsFromFiles } from "../../plan/upgrade";
import { openQuestionOn } from "../../questions/on-phase";
import { serializeDoc } from "../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { planWrites } from "../../record/plan-writes";
import type { RecordPort } from "../../record/ref";
import { openRecordView, recordLayout, viewWith, type RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { withStamp, type SessionFacts } from "../../sessions/stamp";
import { validRequest, type BoardRequest } from "./board-invocation-target";
import { validFieldRequest } from "./field-request-target";
import { dependencies as phaseDependencies } from "./phase-structure-source";
import { draftPlan } from "./plan-draft";

export type StructureRequest = { action: "phase"; spec: string; args: string[] };
export type NativeBoardRequest = BoardRequest | StructureRequest;
type Edit = { command: "add"; intent: AddIntent } | { command: "set"; intent: SetIntent } | { command: "split"; intent: SplitIntent }
  | { command: "task"; intent: Extract<TaskIntent, { action: "add" }> } | { command: "move"; intent: MoveIntent };

const string = { type: "string" } as const;
const add = { after: string, code: string, needs: string, pr: string, task: { type: "string", multiple: true } } as const;
const set = { title: string, outcome: string, needs: string, "needs-deployed": string, "same-files-as": string, pr: string, gate: string };
const id = (text: string) => isPhaseId(text) && text === normalizePhaseHint(text);

function dependencies(text: string) {
  if (text === "none") return [];
  const values = idList(text);
  if (values.length === text.split(",").length && values.every(id) && new Set(values).size === values.length) return values;
}

function splitEdit(spec: string, phase: string, args: string[]): Edit | undefined {
  if (!id(phase)) return;
  const start = args.findIndex(arg => arg.startsWith("--"));
  const titles = start < 0 ? args : args.slice(0, start);
  const flags = args.slice(titles.length);
  if (!titles.length || flags.length % 2 || flags.some((arg, i) => i % 2 ? arg.startsWith("--") : arg !== "--items")) return;
  const assigned = parseItemAssignments(flags.filter((_, i) => i % 2 === 1), titles.length);
  if (typeof assigned === "string") return;
  const items = titles.map((_, index) => assigned.get(index) ?? []);
  if (!items.flat().every(n => Number.isSafeInteger(n) && n > 0)) return;
  return { command: "split", intent: { spec, id: phase, titles, items } };
}

function appendTasks(spec: string, phase: string, flags: string[]): Edit | undefined {
  if (!id(phase) || !flags.length || flags.length % 2 || flags.some((arg, i) => i % 2 ? arg.startsWith("--") : arg !== "--add")) return;
  const texts = flags.filter((_, i) => i % 2 === 1);
  if (new Set(texts).size !== texts.length) return;
  return { command: "task", intent: { spec, phase, action: "add", texts } };
}

function moveTasks(spec: string, args: string[]): Edit | undefined {
  if (args.some(arg => arg.startsWith("--") && arg !== "--to" && arg !== "--from")) return;
  const parsed = parseFlags(args, { to: string, from: string });
  if (!parsed) return;
  const { values: { to, from }, positionals: tasks } = parsed;
  if (!to || !id(to) || (from !== undefined && (!id(from) || from === to))
    || !tasks.length || args.length !== tasks.length + (from ? 4 : 2)
    || tasks.some(task => task.startsWith("-") || task.startsWith("#") || /\s/.test(task))
    || new Set(tasks).size !== tasks.length) return;
  return { command: "move", intent: { spec, tasks, to, ...(from && { from }) } };
}

export function structureEdit(argv: readonly string[]): Edit | undefined {
  if (!Array.isArray(argv) || argv.length < 4 || argv.length > 48
    || argv.some(arg => typeof arg !== "string" || !arg.isWellFormed() || !terminalWord(arg)
      || arg.trim() !== arg || Buffer.byteLength(arg) > 4096)) return;
  const [name, action, spec, target, ...flags] = argv;
  if (name !== "phase" || !spec || !SPEC_NAME.test(spec) || Buffer.byteLength(spec) > 255 || !target || target.startsWith("--")) return;
  if (action === "split") return splitEdit(spec, target, flags);
  if (action === "task") return appendTasks(spec, target, flags);
  if (action === "move") return moveTasks(spec, [target, ...flags]);
  if (flags.length % 2) return;
  const seen = new Set<string>();
  for (let i = 0; i < flags.length; i += 2) {
    const key = flags[i]!;
    if (!key.startsWith("--") || key.includes("=") || flags[i + 1]!.startsWith("--") || (seen.has(key) && key !== "--task")) return;
    seen.add(key);
  }
  if (action === "add") {
    const parsed = parseFlags(flags, add);
    if (!parsed || parsed.positionals.length) return;
    const { after, code, needs, pr, task } = parsed.values;
    const enabled = parseCodeFlag(code);
    const refs = needs ? dependencies(needs) : [];
    if (!refs || (after && !id(after)) || typeof enabled === "string" || (pr && (!isPrGroup(pr) || pr === "none" || enabled === false))) return;
    const edges = { needs: refs, ...(pr && { pr }), ...(enabled !== undefined && { code: enabled }) };
    return { command: "add", intent: { spec, title: target, ...(after && { after }), edges, tasks: task ?? [] } };
  }
  if (action !== "set" || !id(target) || !flags.length) return;
  const parsed = parseFlags(flags, set);
  if (!parsed || parsed.positionals.length) return;
  const { title, outcome, gate, pr } = parsed.values;
  if ((gate && (!isGateKind(gate) || seen.size !== 1)) || (pr && pr !== "none" && !isPrGroup(pr))) return;
  const fields: SetIntent["fields"] = { ...(title && { title }), ...(outcome && { outcome }),
    ...(pr && { pr: pr === "none" ? null : pr }), ...(isGateKind(gate) && { gate }) };
  for (const [flag, key] of [["needs", "needs"], ["needs-deployed", "needsDeployed"], ["same-files-as", "sameFilesAs"]] as const) {
    const text = parsed.values[flag];
    if (text === undefined) continue;
    const refs = dependencies(text);
    if (!refs) return;
    fields[key] = refs;
  }
  return { command: "set", intent: { spec, phase: target, fields } };
}

export function validNativeRequest(input: unknown): input is NativeBoardRequest {
  if (validRequest(input)) return true;
  if (!isRecord(input) || !Array.isArray(input.args)) return false;
  const change = structureEdit(input.args);
  return !!change && isDeepStrictEqual(input, { action: "phase", spec: change.intent.spec, args: input.args });
}

type Apply = { action: "apply"; spec: string; draft: unknown; head: string; guide: string };
type Field = { intent: Omit<FieldIntent, "expected">; prior: string | null };
export type BoardChange = Apply | StructureRequest | (Field & (
  { action: "field" } | { action: "replay" | "keep-pending" | "keep-published"; n: number }
));
export interface ChangeContext {
  facts: SessionFacts;
  now: Date;
  planVersion: number | null;
  statuses: string[];
}

function creation(request: Apply, view: RecordView, { facts, now, planVersion }: ChangeContext) {
  const { action, spec, draft, head, guide } = request;
  if (!isDeepStrictEqual(request, { action, spec, draft, head, guide }) || !fullCommit(head) || !guide.trim()
    || planVersion !== null || view.paths().some(path => path.startsWith("specs/" + spec + "/"))) return;
  const plan = draftPlan(spec, draft, { joinedAt: isoTimestamp(now), joinedFrom: head });
  const header = parseFrontmatter(guide);
  if (!plan || header.kind === "invalid" || (header.kind === "ok"
    && (readFocusFields(header.data).problems.length || readShipField(header.data).problems.length))) return;
  const fields = specFieldsFromFiles(guide);
  if (!isOffered(fields.owner, facts.who)) return;
  return newSpecPlan({ ...plan, spec: { ...plan.spec, ...fields }, card: specCardSeed(guide, spec) }, "plan", () => {});
}

function completeBatch(edit: Edit, before: JoinedPlan) {
  const open = (id: string) => before.phases.find(row => row.id === id && !phaseDocDone(row)
    && !row.gate && !row.parks?.length && !openQuestionOn(before, id));
  switch (edit.command) {
    case "add": return new Set(edit.intent.tasks).size === edit.intent.tasks.length;
    case "set": return !!open(edit.intent.phase);
    case "split": return !!open(edit.intent.id);
    case "task": {
      const target = open(edit.intent.phase);
      return target && edit.intent.texts.every(text => !target.tasks.some(t => t.text === text));
    }
    case "move": {
      const { tasks, to, from } = edit.intent;
      return open(to) && tasks.every(id => {
        const source = before.phases.find(row => row.tasks.some(t => t.id === id));
        return source && source.id !== to && (!from || source.id === from) && open(source.id);
      });
    }
  }
}

function structure(request: StructureRequest, view: RecordView, before: JoinedPlan, context: ChangeContext) {
  const edit = structureEdit(request.args);
  if (!edit || !isDeepStrictEqual(request, { action: "phase", spec: edit.intent.spec, args: request.args }) || view.tip.kind !== "at" || !completeBatch(edit, before)) return;
  const operation = { ...edit, action: "plan" as const, expectedTip: view.tip.sha };
  return pinnedPlan(operation, context.facts, context.now, after =>
    after.phases.every(row => phaseDependencies(after, row)) && !specPlanProblems(after.spec, after.phases).length
      ? undefined : "Incomplete plan or dependency cycle");
}

function changePlan(request: BoardChange, view: RecordView, context: ChangeContext): RecordPlan | undefined {
  const spec = "intent" in request ? request.intent.spec : request.spec;
  const { facts, planVersion, statuses } = context;
  const registration = readSessionDoc(view.doc(sessionDocPath(facts.ref))).doc;
  if (!SPEC_NAME.test(spec) || (view.tip.kind === "at" && recordLayout(view) !== RECORD_LAYOUT)
    || (registration && (registration.spec !== spec || registration.tree !== facts.tree || registration.branch !== facts.branch))) return;
  if (request.action === "apply") return creation(request, view, context);
  const before = readWritablePlan(view, spec);
  if (!before || before.spec.layout !== RECORD_LAYOUT || before.spec.planVersion !== planVersion) return;
  if (request.action === "phase") return structure(request, view, before, context);
  const { intent, prior, action } = request;
  if (!validFieldRequest({ action: "field", intent }) || (prior !== null && typeof prior !== "string")
    || prior === intent.value || (intent.key === "status" && statuses.length && !statuses.includes(intent.value ?? ""))) return;
  if (action === "field") {
    if (!isDeepStrictEqual(request, { action, intent, prior }) || (before.spec[intent.key] ?? null) !== prior) return;
  } else if (!["replay", "keep-pending", "keep-published"].includes(action)
    || !isDeepStrictEqual(request, { action, intent, prior, n: request.n })) return;
  return fieldPlan({ ...intent, expected: prior });
}

export function prepareBoardChange(request: BoardChange, view: RecordView, context: ChangeContext) {
  const plan = changePlan(request, view, context);
  if (!plan) return;
  const fresh = !("n" in request);
  const run = fresh ? withStamp(plan, () => context.facts, context.now) : plan;
  const result = run(view);
  const spec = "intent" in request ? request.intent.spec : request.spec;
  const source = readWritablePlan(view, spec)?.spec;
  const published = "intent" in request ? source?.[request.intent.key] ?? null : undefined;
  const original = (port: RecordPort, sha: string) => {
    const attempt = openRecordView(port, { kind: "at", sha });
    if (!attempt.ok || !source || !("intent" in request)) return false;
    const { facts } = context;
    const stamp = readSessionDoc(attempt.value.doc(sessionDocPath(facts.ref))).doc;
    const proposed = readWritablePlan(attempt.value, spec)?.spec;
    return !!stamp && sameActor(stamp, facts) && stamp.who === facts.who && stamp.spec === spec
      && stamp.branch === facts.branch && stamp.tree === facts.tree && proposed?.joinedFrom === source.joinedFrom
      && proposed.joinedAt === source.joinedAt && (proposed[request.intent.key] ?? null) === request.intent.value;
  };
  if (!("ops" in result)) return fresh ? undefined : { run, changes: [], result, published, original };
  const writes = planWrites(view, result.ops, validateRecordDoc, result.alongside);
  if (writes.kind !== "planned" || !writes.changes.length) return;
  const after = readWritablePlan(viewWith(view, writes.changes), spec);
  const version = (context.planVersion ?? 0) + ("intent" in request ? 0 : 1);
  if (!after || after.spec.planVersion !== version) return;
  const changes = view.tip.kind === "absent"
    ? [{ path: META_PATH, text: serializeDoc({ layout: RECORD_LAYOUT }) }, ...writes.changes] : writes.changes;
  return { run, result, changes, published, original };
}
