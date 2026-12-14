import { pushVerifiedRecord } from "../../record/verified-push";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { validIdeaCard } from "../../cards/idea";
import { pinnedCardProblem, readCardIntent } from "../../cards/intents";
import { cardDocPath, isCardId } from "../../cards/paths";
import { canonicalSource } from "../../cards/source-doc";
import { readHolder } from "../../claims/remote";
import { sameHolder } from "../../claims/remote-payload";
import { managedBoard, type ManagedBoardResult } from "../../commands/managed-board";
import type { CardRequest } from "../../commands/managed-cards";
import { fullCommit } from "../../core/commit";
import { systemGitSeams, type GitSeams } from "../../core/git-seams";
import type { Tip } from "../../core/land-on-ref";
import type { Result } from "../../core/result";
import { loadSettings } from "../../playbook/settings";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, recordLayout } from "../../record/view";
import type { ActiveCardSelection } from "../claude/active-card-source";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { clearQueue } from "./field-request-guard";
import { bindBoardWriter, systemBoardWriter } from "./paired-board-writer";

export type PairedCard = CardRequest & { generation: string; expectedTip: string | null };
export type CardScope = Omit<BoardScope, "operation" | "recovery"> & { operation: PairedCard; prior: unknown };

const denied = { ok: false, reason: "confirm the exact card, source and approved board revision" } as const;
const stale = { ok: false, reason: "board or card changed, reread before continuing" } as const;
const version = (value: unknown): value is string => typeof value === "string" && fullCommit(value);

function valid(request: PairedCard): boolean {
  const { action, generation, expectedTip } = request;
  if (typeof generation !== "string" || !generation.trim() || (expectedTip !== null && !version(expectedTip))) return false;
  if (action === "card-idea") return validIdeaCard(request);
  if (action === "card-import") {
    const { slug, covers, backlogVersion } = request;
    return typeof slug === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug) && version(backlogVersion)
      && (!covers || (Array.isArray(covers) && covers.every(ref => typeof ref === "string")))
      && isDeepStrictEqual(request, { action, generation, expectedTip, slug, backlogVersion, ...(covers && { covers }) });
  }
  if (!expectedTip || !version(request.cardVersion)) return false;
  const { cardVersion } = request;
  if (action === "card-source") {
    const source = canonicalSource(request.source);
    return !!source && isDeepStrictEqual(request, { action, generation, expectedTip, cardVersion, source });
  }
  if (action !== "card-update" || !isCardId(request.id)) return false;
  const { id, fields } = request;
  const intent = readCardIntent({ action: "update", id, fields, ifVersion: cardVersion });
  return intent?.action === "update" && Object.keys(fields).length > 0
    && isDeepStrictEqual(request, { action, generation, expectedTip, cardVersion, id, fields });
}

type CardDeps = PairedBoardDeps & { current?: () => boolean; reserveIdea?(candidate: string): boolean };

function pinBoard(expected: Tip, { cwd, common, holder, operation }: CardScope, deps: CardDeps): GitSeams {
  return { recordPorts(git) {
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return;
    return { ...ports, port: {
      ...ports.port,
      fetchTip() {
        const tip = ports.port.fetchTip();
        return "reason" in tip || isDeepStrictEqual(tip, expected) ? tip : { kind: "failed", reason: stale.reason };
      },
      push(commit, lease) {
        if (!sameHolder(readHolder(git, hostname()), holder) || !isDeepStrictEqual(lease, expected)
          || (deps.current && !deps.current()) || (operation.action === "card-update" && !clearQueue(common))) {
          return { kind: "failed", reason: "card writer or approved board changed" };
        }
        if (operation.action === "card-source" || operation.action === "card-idea") {
          const settings = loadSettings(cwd);
          if (!settings.board.record || settings.docs !== "main") return { kind: "failed", reason: "board settings changed" };
        }
        if (operation.action === "card-idea" && !deps.reserveIdea?.(commit))
          return { kind: "failed", reason: "Reconcile the original idea attempt before writing." };
        if (operation.action === "card-update" || operation.action === "card-source")
          return pushVerifiedRecord(ports.port, commit, lease);
        return ports.port.push(commit, lease);
      },
    } };
  } };
}

export async function runPairedCard(input: InstalledSelection | ActiveCardSelection, request: PairedCard,
  authorize: (scope: CardScope) => Promise<Result<true>>, deps: CardDeps = systemBoardWriter): Promise<ManagedBoardResult> {
  try {
    const operation = structuredClone(request);
    if (!valid(operation) || typeof authorize !== "function") return denied;
    const writer = "kind" in input ? operation.action === "card-source"
      && (await import("../claude/active-card-source")).selectedActiveCard(input, operation)
      : await bindBoardWriter(input, ["spec", "spec-update", "spec-prep"], deps);
    if (!writer) return denied;
    if (!writer.ok) return writer;
    const { cwd, common } = writer.scope;
    const tip: Tip = operation.expectedTip === null ? { kind: "absent" } : { kind: "at", sha: operation.expectedTip };
    const port = gitRecordPort(writer.git);
    if (!port) return stale;
    const current = port.fetchTip();
    if ("reason" in current) return { ok: false, reason: "cannot verify current card record. " + current.reason };
    if (!isDeepStrictEqual(current, tip)) return stale;
    const view = openRecordView(port, tip);
    if (!view.ok || (tip.kind === "at" && recordLayout(view.value) !== RECORD_LAYOUT)) return stale;
    let prior: unknown = null;
    if (operation.action !== "card-import" && operation.action !== "card-idea") {
      const id = operation.action === "card-source" ? operation.source.card : operation.id;
      const problem = pinnedCardProblem(view.value, id, operation.cardVersion, operation.expectedTip);
      if (problem) return { ok: false, reason: problem };
      prior = view.value.doc(cardDocPath(id));
    }
    const intended = { ...writer.scope, operation, prior };
    const scope = structuredClone(intended);
    const approval = await authorize(scope);
    if (approval?.ok !== true || approval.value !== true || !isDeepStrictEqual(scope, intended)) return denied;
    const { expectedTip, ...importRequest } = operation;
    return await managedBoard(cwd, importRequest.action === "card-import" ? importRequest : operation, {
      ...writer.bound, seams: pinBoard(tip, intended, deps),
      async refreshSessions() {
        const active = await writer.bound.refreshSessions();
        return !clearQueue(common)
          ? { ok: false, reason: "reconcile pending board changes before this card operation" } : active;
      },
    });
  } catch { return { ok: false, reason: "cannot confirm the card change, inspect origin and pending work before retrying" }; }
}
