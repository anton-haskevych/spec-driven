import type { PhaseBinding } from "./phase-binding";
import { dispatchPhase } from "./phase-dispatch";
import { parseArgs } from "node:util";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { noteBody } from "../../core/handoff-note";
import { captureHandoffMenu } from "../../launch/numbered-menu";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import type { RestartCatalogs } from "./installed-restart";
import { runManagedInvocation, type ManagedInvocation } from "./managed-invocation";
import { withManagedOrientation } from "./managed-target-native";

type Invocation = Awaited<ReturnType<typeof runManagedInvocation>>;
type Outcome = Extract<Invocation, { ok: true }>["value"];
type Question = Extract<Outcome, { kind: "note-question" | "publication" | "release-only" | "resolution" }>;
type Delivery =
  | { kind: "orientation"; commentary: string; finalAnswer: string }
  | { kind: Question["kind"]; plan: Question["plan"]; finalAnswer: string }
  | (Extract<Outcome, { kind: "closed" }> & { finalAnswer?: string })
  | Exclude<Outcome, { question: string } | { kind: "closed" }>;
type Response = Extract<Invocation, { ok: false }> | { ok: true; value: Delivery };

const usage = [
  "Use resume or execute with one spec and optional phase. Update and handoff require an explicit phase.",
  "For update, supply --task and optional --evidence. For handoff, use --note for the scoped handoff or --save-note for a local file edit only.",
  "Use reply only for an outstanding decision. Updates take no reply. Never pass an answer, approval or session identifier.",
].join(" ");
const invalid = { ok: false, status: "blocked", reason: usage } as const;

function bounded(text: string, bytes: number) {
  return Buffer.byteLength(text) <= bytes && text.isWellFormed() && !text.includes("\0");
}

function line(text: string, bytes: number) {
  return bounded(text, bytes) && terminalWord(text) && text.trim() === text && !text.startsWith("--");
}

function note(text: string) {
  return bounded(text, 65536) && terminalWord(text.replace(/[\t\n]/g, " ")) && !!text.trim() && noteBody(text) === text;
}

export function parseManagedRequest(argv: readonly string[]): ManagedInvocation | undefined {
  try {
    if (!Array.isArray(argv) || argv.length < 3 || argv.length > 8
      || argv.some(arg => typeof arg !== "string" || !bounded(arg, 65600))) return;
    const reply = argv[0] === "reply";
    const [mode, spec, phase, ...args] = reply ? argv.slice(1) : argv;
    if (!mode || !spec || !phase || !line(spec, 255) || !SPEC_NAME.test(spec)
      || !line(phase, 32) || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return;
    const parsed = parseContextRequest([mode, spec, phase]);
    if (parsed.mode !== mode || parsed.name !== spec || parsed.hint !== phase) return;
    const { tokens, values } = parseArgs({ args, tokens: true, strict: true, allowPositionals: false, options: {
      resolution: { type: "string" }, task: { type: "string" }, evidence: { type: "string" }, note: { type: "string" }, "save-note": { type: "string" },
    } });
    if (tokens.some(token => token.kind !== "option") || tokens.length !== Object.keys(values).length) return;
    const target = { spec, phase };
    const { resolution } = values;
    if (resolution !== undefined) {
      if (tokens.length !== 1 || mode !== "handoff" || !bounded(resolution, 65536) || !resolution.trim()) return;
      return { ...target, action: reply ? "confirm-handoff" : "handoff", resolution };
    }
    if (mode === "resume" && !tokens.length) return { ...target, action: reply ? "confirm-resume" : "resume" };
    if (mode === "execute" && !reply && !tokens.length) return { ...target, action: "execute" };
    const { task, evidence, note: joined, "save-note": local } = values;
    if (mode === "update" && !reply && joined === undefined && local === undefined && task && line(task, 1024)
      && (evidence === undefined || line(evidence, 4096))) {
      return { ...target, action: "update", task, ...(evidence && { evidence }) };
    }
    if (mode !== "handoff" || task !== undefined || evidence !== undefined) return;
    if (local !== undefined) {
      if (!reply && joined === undefined && note(local)) return { ...target, action: "note", note: local };
      return;
    }
    if (joined !== undefined && !note(joined)) return;
    return { ...target, action: reply ? "confirm-handoff" : "handoff", ...(joined && { note: joined }) };
  } catch { return; }
}

export function managedDelivery(result: Invocation): Response {
  if (!result.ok) return result;
  const { value } = result;
  switch (value.kind) {
    case "orientation":
      return { ok: true, value: { kind: value.kind, commentary: value.pack, finalAnswer: value.question } };
    case "resolution":
    case "note-question":
    case "publication":
    case "release-only":
      return { ok: true, value: { kind: value.kind, plan: value.plan, finalAnswer: value.question } };
    default:
      return { ok: true, value };
  }
}

export function implicitOrientation(argv: readonly string[]) {
  if (!Array.isArray(argv) || argv.length < 2 || argv.length > 3) return;
  const reply = argv[0] === "reply";
  const args = reply ? argv.slice(1) : [...argv];
  const [mode, spec] = args;
  if (args.length !== 2 || (mode !== "resume" && (reply || mode !== "execute"))
    || typeof spec !== "string" || !line(spec, 255) || !SPEC_NAME.test(spec)) return;
  return { args, stage: reply ? "reply" as const : "question" as const };
}

async function confirmFileHandoff(spec: string, phase: string, readers: RestartCatalogs | undefined, requireCanonical: boolean): Promise<Response> {
  const menu = await captureHandoffMenu(spec, phase, readers).catch(() => undefined);
  if (requireCanonical && !menu)
    return { ok: false, status: "blocked", reason: "Verify the original handoff and its exact reply." };
  if (menu?.issued) return { ok: false, status: "blocked", reason: "This handoff already offered Next sessions. Use the original menu." };
  const result = await runManagedInvocation({ action: "confirm-handoff", spec, phase }, readers);
  if (result.ok && result.value.kind === "closed" && menu) {
    const finalAnswer = await menu.afterClose().catch(() => undefined);
    if (finalAnswer) return { ok: true, value: { ...result.value, finalAnswer } };
  }
  return managedDelivery(result);
}

export async function handoffWithMenu(argv: readonly string[], readers?: RestartCatalogs): Promise<Response> {
  const input = parseManagedRequest(argv);
  if (argv.length !== 4 || input?.action !== "confirm-handoff" || input.note !== undefined) return invalid;
  return confirmFileHandoff(input.spec, input.phase, readers, true);
}

export async function runManagedRequest(argv: readonly string[], readers?: RestartCatalogs, phase?: PhaseBinding,
  handoff: "complete" | "staged" = "complete"): Promise<Response> {
  const orientation = implicitOrientation(argv);
  if (phase !== undefined) {
    if (readers || !phase) return invalid;
    const args = [...argv];
    const step = parseManagedRequest(orientation ? [...args, phase.target.phase] : args);
    return step ? managedDelivery(await dispatchPhase(args, step, phase)) : invalid;
  }
  if (orientation) {
    const { args, stage } = orientation;
    const result = await withManagedOrientation(args, stage, readers, ({ spec, phase, mode }) =>
      runManagedInvocation({ action: stage === "reply" ? "confirm-resume" : mode, spec, phase }, readers));
    return result.ok ? managedDelivery(result.value) : { ...result, status: "blocked" };
  }
  const input = parseManagedRequest(argv);
  if (!input || "resolution" in input) return invalid;
  if (input.action === "confirm-handoff" && input.note === undefined)
    return confirmFileHandoff(input.spec, input.phase, readers, false);
  return managedDelivery(await runManagedInvocation(input, readers, handoff));
}

if (import.meta.main) {
  const result = await runManagedRequest(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
