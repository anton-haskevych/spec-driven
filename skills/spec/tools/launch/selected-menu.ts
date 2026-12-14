import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { offerFor } from "../board/people";
import { changeIfUnchanged } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { gitAt, gitCommonDir } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { readProofFile } from "../runtime/codex/launch-witness";
import { sessionKey } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef } from "../runtime/sessions";
import { interactiveHost } from "./interactive-request-host";
import { hash as digest } from "./selected-attempt";
import { dependencies } from "./selection-dependencies";
import { menuSource, type NumberedTurn } from "./numbered-choice";
import { nextSessions, routeContinuations, type NextSessions, type RoutingEvidence } from "./routing";
import type { Choice } from "./selected-choice";

export type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
type BoardRead = Extract<Awaited<ReturnType<ReturnType<Host["workspace"]>["readBoard"]>>, { ok: true }>["value"];
export { digest };
const path = (common: string, own: SessionRef) => join(common, "spec-driven-selection-" + digest(sessionKey(own)) + ".json");
export const blocked = (reason: string) => ({ ok: false, status: "blocked", reason } as const);
export const changed = blocked("Verify the latest Next sessions menu, active request and assigned checkouts. No new launch.");
export type Intent = { request: string; question?: string; answer?: string; numbered?: NumberedTurn };
export function matches(host: Host, intent: Intent) {
  return host.capture.matchesRequest(intent.request) && (intent.question === undefined
    ? host.capture.originalTurn === host.capture.selectionId
    : host.capture.matchesQuestion(intent.question) && !!intent.answer && host.capture.matchesAnswer(intent.answer));
}

function display(rows: NextSessions["rows"]) {
  return rows.map((row, i) => {
    const path = row.target && "workspace" in row.target && row.target.workspace;
    return (i + 1) + ". " + row.spec + " " + row.phase + " — " + JSON.stringify(row.title) + " · " + JSON.stringify(path);
  });
}

export function rowPin(board: BoardRead, latest: NextSessions, number: string) {
  const selected = routeContinuations({ reply: number }, latest, board.routing);
  const route = selected.ok && selected.value.routes[0];
  if (!route) return;
  const needs = dependencies(board, route);
  return needs && digest([route, needs]);
}

function ready(routing: RoutingEvidence) {
  const { board, session } = routing;
  const rows = offerFor(board, "me").lanes.ready.filter(row =>
    routeContinuations({ reply: "1" }, nextSessions(session, board, [row]), routing).ok).slice(0, 3);
  return nextSessions(session, board, rows);
}

export function menuText(latest: NextSessions) {
  return ["Next sessions", ...display(latest.rows), latest.rows.length
    ? "Choose rows to launch. Add --host claude or --host codex to switch." : "No ready sessions."].join("\n");
}

function menuBinding(host: Host) {
  const { numbered, choiceBinding, ...snapshot } = host.snapshot;
  return digest(snapshot);
}

export async function offerMenu(host: Host, board: BoardRead, latest: NextSessions, request: string) {
  const { common, own } = host.snapshot;
  const file = path(common, own);
  const previous = readProofFile(file);
  const pins = latest.rows.map((_, i) => rowPin(board, latest, String(i + 1)));
  if (pins.some(pin => !pin) || !await host.valid()) return;
  const finalAnswer = menuText(latest);
  const handoff = host.capture.originalTurn !== host.capture.selectionId
    ? { handoff: request, binding: host.capture.peerBinding, menu: digest(finalAnswer) } : undefined;
  const text = JSON.stringify({ request, latest, pins, snapshot: menuBinding(host), finalAnswer, handoff });
  if (Buffer.byteLength(text) <= 64_000 && changeIfUnchanged(file, previous, text)) return finalAnswer;
}

export async function showMenu(request: string, catalogs?: RestartCatalogs) {
  const host = await interactiveHost("question", request, catalogs);
  if (!host.ok) return changed;
  const board = await host.workspace().readBoard();
  if (!board.ok) return blocked(board.reason);
  const finalAnswer = await offerMenu(host, board.value, ready(board.value.routing), request);
  return finalAnswer ? { ok: true, value: { kind: "menu", finalAnswer } } as const : changed;
}

function latestMenu(value: unknown): value is NextSessions {
  return isRecord(value) && isRecord(value.session) && isRecord(value.session.source) && Array.isArray(value.rows)
    && value.rows.length <= 3 && value.rows.every(isRecord);
}

export function readMenu(choice: Choice) {
  if (process.env.CODEX_HOME) return;
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  const common = gitCommonDir(gitAt(realpathSync(process.cwd()), systemRunner));
  if (!own.ok || !common.ok) return;
  const file = path(common.value, own.value);
  const text = readProofFile(file);
  const saved = text && parseJson(text);
  if (!isRecord(saved) || !latestMenu(saved.latest) || typeof saved.request !== "string" || !Array.isArray(saved.pins)
    || typeof saved.finalAnswer !== "string" || !isDeepStrictEqual(own.value, saved.latest.session)) return;
  const { latest, pins, request, finalAnswer: question } = saved;
  if (choice.paste && display(latest.rows)[Number(choice.numbers[0]) - 1] !== choice.paste) return;
  if (menuText(latest) !== question || pins.length !== latest.rows.length) return;
  const source = saved.handoff;
  if (source !== undefined && (!menuSource(source) || source.handoff !== request || source.menu !== digest(question))) return;
  const numbered = menuSource(source) ? { handoff: request, binding: source.binding, menu: source.menu, choice: choice.text } : undefined;
  const intent = { request: numbered ? choice.text : request, question, answer: choice.text, numbered };
  return { latest, pins, intent, current: (host: Host) => menuBinding(host) === saved.snapshot
    && matches(host, intent) && readProofFile(file) === text };
}
