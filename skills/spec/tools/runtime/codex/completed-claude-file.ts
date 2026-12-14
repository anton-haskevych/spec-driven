import { isDeepStrictEqual } from "node:util";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import type { Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { terminalWord } from "../../launch/request";
import { META_PATH } from "../../record/layout";
import { sessionDocPath } from "../../sessions/session-doc";
import { attempt, notePin, orientationBinding } from "../claude/file-bindings";
import type { StageB } from "../claude/handoff-authority-question";
import type { ReleaseScope } from "../native-claim-archive";
import { GENERATION, type WriterInstallation } from "../writer-contract";
import { verifiedFiles } from "./completed-files";
import { readEntry } from "./managed-entry-intent";

type Transfer = Parameters<typeof verifiedFiles>[3] & { board: string; confirmation: PickupConfirmation };
type Scope = ReleaseScope & { previous: WriterInstallation[] };

function connected(git: Git, first: Transfer, second: Transfer) {
  const { spec, phase, branch, defaultBranch, docs } = first.target;
  if (docs !== "main" || first.target.fresh || second.target.fresh || first.main === first.approvedMain
    || second.main === second.approvedMain || first.main !== second.approvedMain
    || !isDeepStrictEqual(second.target, { spec, phase, branch, defaultBranch, docs, head: second.target.head })) return false;
  for (const { entry, confirmation, board, approvedMain } of [first, second]) {
    const { registration } = entry.receipt;
    if (registration.kind !== "registered" || registration.sha !== board || confirmation.plan !== "files"
      || confirmation.main !== approvedMain) return false;
  }
  const out = (...argv: string[]) => {
    const read = git.run(["--no-replace-objects", ...argv]);
    if (!read.code && !read.stderr && read.stdout.endsWith("\n")) return read.stdout.slice(0, -1);
  };
  const parents = (sha: string) => out("show", "-s", "--format=%P", sha);
  const changed = (base: string, tip: string) => out("diff", "--no-renames", "--name-status", base, tip);
  const sync = second.target.head;
  if (parents(sync) !== first.head + " " + first.main || !git.out(["--no-replace-objects", "diff", "--quiet", first.head, sync, "--"]).ok)
    return false;
  const prior = first.confirmation.recordHead;
  const ended = second.confirmation.recordHead;
  const session = sessionDocPath(first.confirmation.own);
  if (prior === null) {
    if (parents(first.board) !== "" || out("ls-tree", "-r", "--name-only", first.board) !== META_PATH + "\n" + session) return false;
  } else if (!fullCommit(prior) || parents(first.board) !== prior || changed(prior, first.board) !== "A\t" + session) return false;
  return !!ended && fullCommit(ended) && parents(ended) === first.board && changed(first.board, ended) === "D\t" + session
    && parents(second.board) === ended && changed(ended, second.board) === "A\t" + sessionDocPath(second.confirmation.own);
}

function originalPickup(scope: Scope, file: string, first: Transfer) {
  const text = readEntry(file + ".claude-ready");
  if (!text) return;
  const { pickup, receipt, orientation }: StageB = JSON.parse(text);
  const { confirmation, target, entry } = first;
  const { own, holder, cwd, spec, phase } = confirmation;
  const { generation } = scope.operation;
  const { completed, turn, scope: prior } = pickup;
  const { receipt: caller, codex, request, packDigest } = prior;
  const { selectionId, pid, procStart, scope: marketplace } = caller;
  const [a, b] = scope.previous;
  if (!a || !b || !GENERATION.test(selectionId) || !Number.isSafeInteger(pid) || pid <= 0 || typeof procStart !== "string"
    || !procStart || !["user", "project", "local"].includes(marketplace) || !/^[a-f0-9]{64}$/.test(packDigest)
    || !/^spec-driven@[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(codex.id)
    || !isDeepStrictEqual(codex, { ...b.candidate, id: codex.id, enabled: true })
    || !isDeepStrictEqual(caller, { kind: "claude-entry", selectionId, cwd, common: scope.common, gitDir: scope.common,
      ref: own, pid, procStart, scope: marketplace, assetsAtEntry: a.candidate })
    || ![`resume ${spec} ${phase}`, `resume ${spec} phase ${phase}`].includes(request)
    || !isDeepStrictEqual(prior, { action: "confirm", request, generation, receipt: caller, codex, confirmation, packDigest })
    || !isDeepStrictEqual(pickup, { kind: "confirmed-resume", completed, turn, scope: prior, approved: true, unanswered: false })
    || !isDeepStrictEqual(receipt, entry.receipt) || text !== JSON.stringify({ pickup, receipt, orientation })) return;
  const intent = JSON.stringify({ schema: 1, own, holder, cwd, generation, target, stage: "orientation", confirmation: prior.confirmation });
  if (orientation !== readEntry(file + ".claude") || orientationBinding(pickup, intent) !== orientation) return;
  return { pickup, receipt, orientation };
}

export function priorClaudeFile(git: Git, scope: Scope, file: string, first: Transfer, second: Transfer) {
  if (!connected(git, first, second)) return false;
  const ready = originalPickup(scope, file, first);
  const saved = readEntry(file + ".handoff");
  const marker = parseJson(saved ?? "");
  const pin = readEntry(file + ".claude-note");
  const recorded = parseJson(pin ?? "");
  if (!ready || !isRecord(marker) || !isRecord(marker.claude) || !isRecord(recorded)) return false;
  const { pickup, receipt, orientation } = ready;
  const caller = pickup.scope.receipt;
  const turns = [pickup.completed, pickup.turn, recorded.turn, marker.claude.turn];
  if (typeof recorded.turn !== "string" || typeof marker.claude.turn !== "string" || new Set(turns).size !== turns.length
    || turns.some(turn => typeof turn !== "string" || turn.length > 512 || !terminalWord(turn) || turn.trim() !== turn
      || turn === caller.ref.id || turn === caller.selectionId)) return false;
  const files = verifiedFiles(git, scope.cwd, { entry: file, ticks: false, claude: true }, first, { pickup: second.target.head, note: second.note });
  const work = files && files.commits.at(-2)?.sha;
  if (!files || !work) return false;
  const { head, note, approvedMain: main, board, target } = first;
  const { spec, phase, branch, defaultBranch, docs } = target;
  const { recordHead, plan, originKey, cwd, own, holder } = first.confirmation;
  const confirmation = { spec, phase, branch, defaultBranch, docs, head: target.head, main, recordHead, plan, originKey, cwd, own, holder };
  const destination = { originKey, branch, docs: defaultBranch, release: true, endRegistration: true } as const;
  const history = { main, board, commits: files.commits };
  const { binding, nonce } = receipt;
  for (const request of [`handoff ${spec} ${phase}`, `handoff ${spec} phase ${phase}`]) {
    const proposal = { caller, selectionId: caller.selectionId, request, generation: scope.operation.generation, receipt, confirmation,
      orientation, head, path: files.path, note, action: "handoff", noteTurn: recorded.turn, destination, history } as const;
    const claude = attempt(proposal, marker.claude.turn);
    if (saved === JSON.stringify({ schema: 1, binding, nonce, head, plan: { kind: "files" }, claude })
      && pin === notePin(proposal, pickup, work, recorded.turn, "active")) return true;
  }
  return false;
}
