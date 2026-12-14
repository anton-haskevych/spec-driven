import { isPhaseId, normalizePhaseHint } from "../context/request";
import { isRecord } from "../core/frontmatter";
import { SPEC_NAME } from "./title";

export interface NumberedTurn {
  handoff: string;
  binding: string;
  menu: string;
  choice: string;
  preview?: { choice: string; binding: string; question: string };
  confirmations?: readonly string[];
}

export const menuDigest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export function menuHandoff(spec: string | undefined, phase: string | undefined) {
  if (typeof spec === "string" && spec.length <= 255 && SPEC_NAME.test(spec)
    && typeof phase === "string" && phase.length <= 32 && isPhaseId(phase) && normalizePhaseHint(phase) === phase)
    return "handoff " + spec + " " + phase;
}

export function menuSource(value: unknown): value is Record<string, unknown> & Pick<NumberedTurn, "handoff" | "binding" | "menu"> {
  if (!isRecord(value) || typeof value.handoff !== "string" || !menuDigest(value.binding) || !menuDigest(value.menu)) return false;
  const [, spec, phase] = value.handoff.split(" ");
  return menuHandoff(spec, phase) === value.handoff;
}

export function numberedTurn(value: unknown): value is NumberedTurn {
  if (!isRecord(value) || !menuSource(value) || typeof value.choice !== "string") return false;
  const args = numberedArgs(["next", ...value.choice.split(" ")]);
  if (!args || args.text !== value.choice) return false;
  if (!("preview" in value)) return Object.keys(value).length === 4;
  const preview = value.preview;
  if (Object.keys(value).length !== 5 || !isRecord(preview) || Object.keys(preview).length !== 3
    || typeof preview.choice !== "string" || !menuDigest(preview.binding) || !menuDigest(preview.question)) return false;
  const selected = previewArgs(["next", ...preview.choice.split(" ")]);
  return !!selected && selected.text === preview.choice && selected.numbers.includes(args.number)
    && (!args.host || args.host === selected.host);
}

export function numberedHost(turn: NumberedTurn) {
  const args = numberedArgs(["next", ...turn.choice.split(" ")]);
  return args?.host ?? (turn.preview && previewArgs(["next", ...turn.preview.choice.split(" ")])?.host);
}

type Stage = "question" | "reply" | "reconcile";

export function numberedArgs(argv: readonly string[]) {
  if (!Array.isArray(argv) || !argv.every(arg => typeof arg === "string")) return;
  const stage: Stage = argv[0] === "reply" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  const [next, number, flag, host] = args;
  if (next !== "next" || !number || !/^[1-3]$/.test(number)) return;
  if (args.length === 2) return { stage, number, text: number };
  if (args.length === 4 && flag === "--host" && (host === "claude" || host === "codex"))
    return { stage, number, host, text: args.slice(1).join(" ") } as const;
}

export function previewArgs(argv: readonly string[]) {
  if (!Array.isArray(argv) || argv[0] !== "next" || argv.length > 9 || !argv.every(arg => typeof arg === "string")) return;
  const args = argv.slice(1);
  const text = args.join(" ");
  const override = args.at(-2) === "--host";
  const host = override ? args.at(-1) : undefined;
  if (override && host !== "claude" && host !== "codex") return;
  const rows = override ? args.slice(0, -2) : args;
  const words = rows[0] === "start";
  if (words && (rows.length % 2 || rows.some((arg, i) => i > 0 && !(i % 2) && arg !== "and"))) return;
  const numbers = words ? rows.filter((_, i) => i % 2) : rows;
  if (numbers.length < 2 || numbers.length > 3 || new Set(numbers).size !== numbers.length
    || !numbers.every(number => /^[1-3]$/.test(number))) return;
  return { numbers, text, host: host === "codex" || host === "claude" ? host : undefined } as const;
}
