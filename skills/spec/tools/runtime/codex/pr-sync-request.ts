import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isPrGroup } from "../../claims/pr-claim";
import { NETWORK } from "../../core/remote-push";
import { SPEC_NAME } from "../../launch/title";
import { DEFAULT_PR_GROUP, prBranch, readPrDoc } from "../../plan/docs/pr-doc";
import { prDocPath } from "../../plan/kinds";
import { statusChange } from "../../plan/pr-sync-send";
import { HOLD_LABEL } from "../../pr/actions/hold";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "./board-invocation";
import { pendingRecordCount } from "./record-status";
import type { RestartCatalogs } from "./installed-restart";
import { previewPairedPrSync, runPairedPrStatus, type PairedPrSync } from "./paired-pr-sync";
import { readPrObservation, type PrTarget } from "./pr-sync-observation";

const blocked = { ok: false, reason: "Verify this registered Codex checkout, linked PR, exact head and current board before syncing." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function parsePrSyncRequest(argv: readonly string[]) {
  if (!Array.isArray(argv) || (argv.length !== 3 && argv.length !== 4)) return;
  const [pr, action, spec, group = DEFAULT_PR_GROUP] = argv;
  if (pr === "pr" && action === "sync" && typeof spec === "string" && SPEC_NAME.test(spec)
    && typeof group === "string" && isPrGroup(group)) return { spec, group };
}

function linked(bound: BoardBinding, spec: string, group: string) {
  const { git, pin } = bound;
  const branch = prBranch(spec, group);
  if (pin.branch !== "refs/heads/" + branch) return;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return;
  const view = openRecordView(port, tip);
  if (!view.ok) return;
  const doc = readPrDoc(view.value.doc(prDocPath(spec, group))).doc;
  if (!doc?.number || !["open", "draft", "green"].includes(doc.state) || doc.group !== group
    || doc.branch !== branch || doc.headRefOid !== pin.head || doc.mergedSha || doc.mergedAt) return;
  const origin = git.out(["remote", "get-url", "origin"]);
  const base = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const head = git.out(["ls-remote", "origin", "HEAD"], NETWORK);
  if (!origin.ok || !base.ok || !base.value.startsWith("origin/") || !head.ok) return;
  const main = head.value.split("\t")[0];
  if (!main || head.value !== main + "\tHEAD") return;
  const target: PrTarget = { number: doc.number, origin: origin.value, originKey: pin.originKey, head: pin.head,
    branch, base: base.value.slice(7), main };
  return { target, doc, expectedTip: tip.sha };
}

async function preview(bound: BoardBinding, args: readonly string[]) {
  const request = parsePrSyncRequest(args);
  if (!request || !bound.active.matchesRequest(args.join(" ")) || !bound.current() || pendingRecordCount(bound.common) !== 0) return;
  const writer = await boardWriterSelection(bound);
  if (!writer || bound.input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return;
  const { spec, group } = request;
  const link = linked(bound, spec, group);
  if (!link) return;
  const { expectedTip, target, doc } = link;
  const { branch, number, head, main } = target;
  const operation: PairedPrSync = { action: "pr-sync", spec, group, generation: writer.generation, expectedTip, branch, number, headRefOid: head };
  const current = () => bound.current() && pendingRecordCount(bound.common) === 0;
  const observation: { current?: ReturnType<typeof readPrObservation> } = {};
  const verified = await previewPairedPrSync(bound.input, operation, name => {
    if (name !== branch || !current()) return blocked;
    observation.current = readPrObservation(bound.cwd, target, bound.deps.runner);
    return current() ? observation.current : blocked;
  }, bound.deps);
  if (!verified.ok || verified.value.main !== main || !observation.current?.ok) return;
  const evidence = observation.current.value;
  const scope = verified.value;
  const { view, login, labels, review } = evidence;
  const lines = [
    view.url + " on " + branch + " at " + head + ".",
    "Target " + target.base + " at " + main + ". GitHub account " + JSON.stringify(login) + ".",
    "Checks " + JSON.stringify(view.checks.map(({ workflow, name, bucket }) => ({ workflow, name, bucket }))),
    "Review status — " + review + "." + (labels.some(label => label.toLowerCase() === HOLD_LABEL) ? " The hold stays in place." : ""),
  ];
  const receipt = digest([bound.pin, args, target, scope]);
  if (!scope.changes.length) return { receipt, unchanged: lines.concat("Board status remains " + doc.state + ".").join("\n\n") };
  const change = statusChange(operation, scope.prior, scope.changes);
  if (!change) return;
  const readPr = (name: string) => {
    if (name !== branch || !current()) return blocked;
    const fresh = readPrObservation(bound.cwd, target, bound.deps.runner);
    return fresh.ok && current() && isDeepStrictEqual(fresh.value, evidence) ? fresh : blocked;
  };
  return { operation, scope, readPr, receipt, message: [...lines, "Recorded " + change.next + " on the board."].join("\n\n") } as const;
}

function queueRefusal(bound: BoardBinding) {
  const pending = pendingRecordCount(bound.common);
  if (pending === 0) return;
  const detail = pending === null ? "Pending work is unknown." : "Pending changes: " + pending + ".";
  return { ok: false, reason: detail + " Check record status and keep the queue intact." } as const;
}

export async function runPrSyncRequest(argv: readonly string[], readers?: RestartCatalogs) {
  let spent = false;
  try {
    if (!parsePrSyncRequest(argv)) return blocked;
    const args = [...argv];
    const bound = await bindBoardInvocation("question", readers);
    if (!bound || bound.active.selectionId !== bound.pin.originalTurn) return blocked;
    const pending = queueRefusal(bound);
    if (pending) return pending;
    const draft = await preview(bound, args);
    if (!draft || !(await bound.active.refresh()).ok || !bound.current() || queueRefusal(bound)) return blocked;
    if ("unchanged" in draft) return bound.consume(draft.receipt)
      ? { ok: true, value: { kind: "unchanged", message: draft.unchanged } } as const : blocked;
    const result = await runPairedPrStatus(bound.input, draft.operation, {
      readPr: draft.readPr,
      pending: () => bound.current() ? pendingRecordCount(bound.common) : null,
      async authorize(scope) {
        if (!isDeepStrictEqual(scope, draft.scope) || scope.selectionId !== bound.active.selectionId
          || !(await bound.active.refresh()).ok || pendingRecordCount(bound.common) !== 0 || !bound.consume(draft.receipt)) return blocked;
        spent = true;
        return { ok: true, value: true };
      },
    }, bound.deps);
    if (result.ok && result.value.kind === "landed" && spent && bound.current()
      && isDeepStrictEqual(result.attemptedBy, { ref: bound.input.expectedOwn, host: bound.holder.host }))
      return { ok: true, value: { ...result.value, message: draft.message } } as const;
    const reason = queueRefusal(bound)?.reason ?? (result.ok ? blocked.reason : result.reason);
    return spent ? { ok: false, uncertain: true, reason: reason + " Verify the board before retrying." } as const
      : { ok: false, reason } as const;
  } catch { return spent ? { ...blocked, uncertain: true, reason: "Verify the board before retrying." } as const : blocked; }
}

if (import.meta.main) {
  const result = await runPrSyncRequest(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
