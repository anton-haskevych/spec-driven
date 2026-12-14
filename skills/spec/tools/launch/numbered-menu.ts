import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { menuText, offerMenu } from "./selected-menu";
import { offerFor } from "../board/people";
import { changeIfUnchanged, createExclusive } from "../claims/atomic-file";
import { recordedHandoff } from "../commands/handoff-intent";
import { isRecord } from "../core/frontmatter";
import { gitAt, gitCommonDir } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { publicationAnswer } from "../runtime/codex/branch-release";
import { completedHandoff } from "../runtime/codex/completed-handoff";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { readProofFile } from "../runtime/codex/launch-witness";
import { handoffHistory } from "../runtime/handoff-history";
import { sameSession, sessionKey } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef } from "../runtime/sessions";
import { interactiveHost } from "./interactive-request-host";
import { menuDigest, menuHandoff, menuSource, numberedArgs, numberedHost, numberedTurn, previewArgs } from "./numbered-choice";
import { nextSessions, routeContinuations, type RoutingEvidence } from "./routing";

type Host = Extract<Awaited<ReturnType<typeof interactiveHost>>, { ok: true }>;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const receipt = (common: string, own: SessionRef) => join(common, "spec-driven-next-" + digest(sessionKey(own)) + ".json");

function verifiedMenu(host: Host, route: RoutingEvidence, handoff: string, binding: string) {
  const { common, cwd, holder, generation, originKey, own } = host.snapshot;
  const [, spec, phase] = handoff.split(" ");
  if (!spec || !phase || !sameSession(own, route.session) || route.board.here !== cwd) return;
  const history = handoffHistory(common);
  const record = recordedHandoff(cwd, { generation, spec, phase }, { own, holder, runner: systemRunner });
  if (!history || history.claude || !record || record.text !== history.text) return;
  const tip = completedHandoff({ common, cwd, holder, originKey, previous: host.pair, revision: host.pair[0]!.candidate.revision,
    operation: { generation }, runner: systemRunner }, history);
  if (tip === undefined || record.receipt.value.main !== route.board.base.sha) return;
  const rows = offerFor(route.board, "me", spec).lanes.ready.filter(row => row.next === "execute" && row.phase
    && row.target && "workspace" in row.target && row.target.workspace !== cwd)
    .toSorted((a, b) => Number(b.spec === spec) - Number(a.spec === spec))
    .filter(row => routeContinuations({ reply: "1" }, nextSessions(own, route.board, [row]), route).ok).slice(0, 3);
  const latest = nextSessions(own, route.board, rows);
  if (!rows.length) return;
  const planned = rows.map((_, index) => routeContinuations({ reply: String(index + 1) }, latest, route));
  if (planned.some(plan => !plan.ok)) return;
  const key = digest([binding, history.key, generation, originKey, holder, host.snapshot.identity, tip, route.board.base.sha, latest, planned]);
  const text = menuText(latest);
  return { latest, text, menu: digest(text), items: rows.map(({ spec, phase }) => ({ spec, phase, key })) };
}

export async function captureHandoffMenu(spec: string, phase: string, catalogs?: RestartCatalogs) {
  const handoff = menuHandoff(spec, phase);
  if (!handoff) return;
  const host = await interactiveHost("reply", handoff, catalogs);
  if (!host.ok || !host.capture.peerBinding || !host.capture.matchesAnswer(publicationAnswer)) return;
  const binding = host.capture.peerBinding;
  const file = receipt(host.snapshot.common, host.snapshot.own);
  const text = readProofFile(file);
  const saved = text && parseJson(text);
  return {
    issued: isRecord(saved) && saved.handoff === handoff && saved.binding === binding,
    async afterClose() {
      if (text !== undefined) return;
      const observed = await host.workspace().readBoard();
      const menu = observed.ok && verifiedMenu(host, observed.value.routing, handoff, binding);
      if (observed.ok && menu && await host.valid() && createExclusive(file,
        JSON.stringify({ handoff, binding, menu: menu.menu, items: menu.items }), crypto.randomUUID()))
        return offerMenu(host, observed.value, menu.latest, handoff);
    },
  };
}

function savedMenu() {
  if (process.env.CODEX_HOME) return;
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  const common = gitCommonDir(gitAt(realpathSync(process.cwd()), systemRunner));
  if (!own.ok || !common.ok) return;
  const file = receipt(common.value, own.value);
  const text = readProofFile(file);
  const saved = text && parseJson(text);
  if (!text || !menuSource(saved) || !Array.isArray(saved.items) || saved.items.length > 3) return;
  const { handoff, binding, menu, items } = saved;
  const source = { handoff, binding, menu };
  const rows = (caller: Host, routing: RoutingEvidence) => {
    const fresh = verifiedMenu(caller, routing, handoff, binding);
    if (fresh && fresh.menu === menu && isDeepStrictEqual(fresh.items, items)) return fresh.latest;
  };
  return { file, text, saved, source, items, rows };
}

interface Coordination {
  preflight: string;
  questions: string[];
  decisions: string[];
  sender?: string;
  recovery?: object;
}

export function menuForCoordination(args: NonNullable<ReturnType<typeof previewArgs>>) {
  const stored = savedMenu();
  if (!stored) return;
  const { file, text, source, items, rows, saved } = stored;
  const original = { ...source, items };
  const { coordination } = saved;
  if (text !== JSON.stringify({ ...original, coordination }) || args.numbers.some(number => !items[Number(number) - 1])) return;
  const turn = { ...source, choice: args.text };
  const current = () => readProofFile(file) === text;
  return {
    turn, current, rows, coordination, roster: digest(original),
    advance(state: { preview: { choice: string; binding: string; question: string } } | { coordination: Coordination }) {
      const next = JSON.stringify({ ...original, ...state });
      return Buffer.byteLength(next) <= 64_000 && current() && changeIfUnchanged(file, text, next) && readProofFile(file) === next;
    },
  };
}

export function menuForPreview(args: NonNullable<ReturnType<typeof previewArgs>>) {
  const menu = menuForCoordination(args);
  if (!menu || menu.coordination !== undefined) return;
  const { turn, current, rows } = menu;
  return {
    turn, current, rows,
    save(caller: Host, finalAnswer: string) {
      const binding = caller.capture.choiceBinding;
      if (!binding || !current()) return false;
      const preview = { choice: args.text, binding, question: digest(finalAnswer) };
      return menu.advance({ preview });
    },
  };
}

export function numberedRequest(argv: readonly string[]) {
  const args = numberedArgs(argv);
  const stored = args && savedMenu();
  if (!args || !stored) return;
  const { file, text, source, items, saved } = stored;
  const { selected, sent, preview } = saved;
  const turn = { ...source, choice: args.text, ...(preview !== undefined && { preview }) };
  if (!numberedTurn(turn)) return;
  const item = items[Number(args.number) - 1];
  if (!isRecord(item) || typeof item.spec !== "string" || typeof item.phase !== "string") return;
  const { stage, number } = args;
  const host = numberedHost(turn);
  const original = { ...source, items, ...(turn.preview && { preview: turn.preview }) };
  if (stage !== "question" && !menuDigest(selected)) return;
  const savedState = { ...original, ...(stage !== "question" && { selected }), ...(stage === "reconcile" && { sent: true }) };
  if (text !== JSON.stringify(savedState) || (stage === "reconcile" && sent !== true)) return;
  let pinned = text;
  const current = () => readProofFile(file) === pinned;
  const selection = {
    turn, number, current,
    matches(caller: Host) {
      return current() && !!caller.capture.choiceBinding && (stage === "question" || selected === caller.capture.choiceBinding);
    },
    rows(caller: Host, routing: RoutingEvidence) {
      const latest = stored.rows(caller, routing);
      if (!latest || !current()) return;
      if (turn.preview) {
        const group = previewArgs(["next", ...turn.preview.choice.split(" ")]);
        if (!group) return;
        const fresh = routeContinuations({ reply: group.numbers.join(" "), host }, latest, routing);
        if (!fresh.ok || !fresh.value.routes.some(route => String(route.number) === number)) return;
      }
      return latest;
    },
    advance(caller: Host) {
      if (stage === "reconcile" || !this.matches(caller)) return false;
      const next = JSON.stringify({ ...original, selected: caller.capture.choiceBinding, ...(stage === "reply" && { sent: true }) });
      if (!changeIfUnchanged(file, pinned, next)) return false;
      pinned = next;
      return current();
    },
  };
  return { stage, host, spec: item.spec, phase: item.phase, text: args.text, selection };
}
