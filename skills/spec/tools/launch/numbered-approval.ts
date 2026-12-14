import { sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { sameSource } from "../runtime/identity";
import { answer, proposal } from "./interactive-request-approval";
import { menuDigest, previewArgs } from "./numbered-choice";
import { menuForCoordination } from "./numbered-menu";
import { preflightNumbered } from "./numbered-preview";
import type { InteractiveTarget } from "./interactive";

type Step = "prepare" | "first" | "second";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const blocked = { ok: false, reason: "Verify both independent rows and their separate launch confirmations. No sessions started." } as const;

type Row = { number: number; target: InteractiveTarget };
export function pairQuestions(snapshot: object, menu: Pick<NonNullable<ReturnType<typeof menuForCoordination>>, "turn" | "roster">,
  targets: readonly Row[], scope: string, decisions: readonly string[]) {
  const preflight = digest([{ ...snapshot, numbered: menu.turn }, menu.roster, targets, scope]);
  const questions = targets.map(({ target, number }, i) =>
    proposal({ preflight, number, earlier: decisions.slice(0, i) }, target));
  return { preflight, questions };
}

export function pairRecovery(targets: readonly Row[], scope: string, sender: string, receipts: readonly object[]) {
  return { schema: 1, targets, scope, receipts, checksum: digest([sender, targets, scope, receipts]) };
}

function priorQuestions(step: Step, state: unknown) {
  if (step === "prepare") return state === undefined ? [] : undefined;
  if (!isRecord(state) || !Array.isArray(state.questions) || !state.questions.every(menuDigest)
    || state.questions.length !== (step === "first" ? 1 : 2) || !Array.isArray(state.decisions)
    || state.decisions.length !== state.questions.length - 1 || !state.decisions.every(menuDigest) || state.sender !== undefined) return;
  return state.questions;
}

export async function numberedApproval(step: Step, argv: readonly string[], catalogs?: RestartCatalogs) {
  try {
    const args = previewArgs(argv);
    if (!args || args.numbers.length !== 2 || args.host === "claude" || !["prepare", "first", "second"].includes(step)) return blocked;
    const menu = menuForCoordination(args);
    if (!menu) return blocked;
    const prior = priorQuestions(step, menu.coordination);
    if (!prior) return blocked;
    const turn = { ...menu.turn, ...(prior.length && { confirmations: prior }) };
    const result = await preflightNumbered(args, { ...menu, turn }, catalogs);
    if (!result.ok) return result;
    const { host, targets, selection, deferred } = result.value;
    const [one, two] = targets;
    if (targets.length !== 2 || deferred.length || !one || !two || one.target.spec === two.target.spec
      || one.target.cwd === two.target.cwd || one.target.cwd.startsWith(two.target.cwd + sep)
      || two.target.cwd.startsWith(one.target.cwd + sep) || one.target.branch === two.target.branch
      || targets.some(({ target, number }, i) => target.mode !== "execute" || String(number) !== args.numbers[i]
        || !sameSource(target.installation.source, LOCAL_CODEX))) return blocked;
    const { decisionBindings, peerBinding: sender } = host.capture;
    const decisions = [...(decisionBindings ?? [])];
    if (!sender || decisions.length !== prior.length || new Set(decisions).size !== decisions.length
      || (prior.length && !host.capture.matchesAnswer(answer))) return blocked;
    const scope = digest(selection);
    const { preflight, questions } = pairQuestions(host.snapshot, menu, targets, scope, decisions);
    const shown = questions.slice(0, prior.length).map(digest);
    if (prior.length && (!host.capture.matchesQuestion(questions[prior.length - 1]!)
      || !isDeepStrictEqual(menu.coordination, { preflight, questions: shown, decisions: decisions.slice(0, -1) }))) return blocked;
    if (!await host.valid() || !menu.current()) return blocked;
    const next = questions[prior.length];
    if (next) {
      const coordination = { preflight, questions: [...shown, digest(next)], decisions };
      if (!menu.advance({ coordination })) return blocked;
      return { ok: true, value: { kind: "question", number: targets[prior.length]!.number, finalAnswer: next } } as const;
    }
    const coordination = { preflight, questions: shown, decisions, sender };
    if (!menu.advance({ coordination: { ...coordination, recovery: pairRecovery(targets, scope, sender, []) } })) return blocked;
    return { ok: true, value: { kind: "confirmed", dispatch: false,
      proof: { ...coordination, targets: [one, two], actor: host.snapshot.own, cwd: host.snapshot.cwd } } } as const;
  } catch { return blocked; }
}
