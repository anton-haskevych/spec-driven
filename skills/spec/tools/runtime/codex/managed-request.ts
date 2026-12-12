import { parseArgs } from "node:util";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { noteBody } from "../../core/handoff-note";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import type { RestartCatalogs } from "./installed-restart";
import { runManagedInvocation, type ManagedInvocation } from "./managed-invocation";

type Invocation = Awaited<ReturnType<typeof runManagedInvocation>>;
type Outcome = Extract<Invocation, { ok: true }>["value"];
type Question = Extract<Outcome, { kind: "publication" | "update" }>;
type Delivery =
  | { kind: "orientation"; commentary: string; finalAnswer: string }
  | { kind: Question["kind"]; plan: Question["plan"]; finalAnswer: string }
  | Exclude<Outcome, { question: string }>;
type Response = Extract<Invocation, { ok: false }> | { ok: true; value: Delivery };

const usage = [
  "Use resume, execute, update or handoff followed by one spec and phase.",
  "For update, supply --task and optional --evidence. For handoff, use --save-note for a local note or --note for a joined plan.",
  "Only after the user replies, repeat the exact request with reply first. Never pass an answer, approval or session identifier.",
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
      task: { type: "string" }, evidence: { type: "string" }, note: { type: "string" }, "save-note": { type: "string" },
    } });
    if (tokens.some(token => token.kind !== "option") || tokens.length !== Object.keys(values).length) return;
    const target = { spec, phase };
    if (mode === "resume" && !tokens.length) return { ...target, action: reply ? "confirm-resume" : "resume" };
    if (mode === "execute" && !reply && !tokens.length) return { ...target, action: "execute" };
    const { task, evidence, note: joined, "save-note": local } = values;
    if (mode === "update" && joined === undefined && local === undefined && task && line(task, 1024)
      && (evidence === undefined || line(evidence, 4096))) {
      return { ...target, action: reply ? "confirm-update" : "update", task, ...(evidence && { evidence }) };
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
    case "publication":
    case "update":
      return { ok: true, value: { kind: value.kind, plan: value.plan, finalAnswer: value.question } };
    default:
      return { ok: true, value };
  }
}

export async function runManagedRequest(argv: readonly string[], readers?: RestartCatalogs): Promise<Response> {
  const input = parseManagedRequest(argv);
  if (!input) return invalid;
  return managedDelivery(await runManagedInvocation(input, readers));
}

if (import.meta.main) {
  const result = await runManagedRequest(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
