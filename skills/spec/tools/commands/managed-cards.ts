import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { BACKLOG_DIR, parseBacklogItem } from "../backlog/items";
import { backlogCardIntent, importCardPlan } from "../cards/backlog-card";
import { ideaCardPlan, type IdeaCard } from "../cards/idea";
import { cardProblems } from "../cards/check";
import { MANAGED_SOURCE, managedSourcePlan, pinnedCardProblem, readCardIntent, readManagedSource } from "../cards/intents";
import { CARDS_FOLDER, isCardId, SOURCES_FOLDER } from "../cards/paths";
import { resolveAssignee } from "../cards/people";
import { updateCardPlan, type CardFields } from "../cards/plans";
import type { SourceDoc } from "../cards/source-doc";
import { fullCommit } from "../core/commit";
import { authorName } from "../core/git";
import type { Result } from "../core/result";
import { isoTimestamp } from "../core/schedule";
import { boardBase } from "../plan/board-base";
import { managedCardRunners } from "../plan/intents";
import { validateRecordDoc } from "../plan/kinds";
import { readPlansAt } from "../plan/read-plans";
import { recordWorld, sendRecordIntent } from "../plan/record-send";
import { loadSettings } from "../playbook/settings";
import { blobVersion } from "../record/document";
import type { RecordWrite } from "../record/outbox";
import { OLDER_PLUGIN, writeRecord, type RecordPlan, type StoreWrite } from "../record/write";
import type { BoardSession } from "../sessions/board-writer";
import { withStamp } from "../sessions/stamp";
import { coverProblems } from "./card/add";
import { dryRun, writtenReason } from "./card/send";
import type { FieldWriteDeps, FieldWritten } from "./spec-field-write";

export type CardRequest =
  | IdeaCard
  | { action: "card-import"; slug: string; backlogVersion: string; covers?: readonly string[] }
  | { action: "card-source"; source: SourceDoc; cardVersion: string; expectedTip?: string }
  | { action: "card-update"; id: string; fields: CardFields; cardVersion: string; expectedTip: string };

type Deps = FieldWriteDeps & { boardSession: BoardSession };
type Written = Exclude<FieldWritten, { kind: "refused" }>;

function selectedBacklog(file: string, version: string) {
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile() || realpathSync(file) !== file) return;
  const text = readFileSync(file, "utf8");
  return blobVersion(text) === version ? text : undefined;
}

function outcome(write: RecordWrite | StoreWrite, session: BoardSession, action: "import" | "source" | "update" | "add", line?: string): Result<Written> {
  const held = session.verifyLease();
  if (!held.ok) {
    const prefix = write.kind === "landed" ? "card landed at " + write.tip + ". " : "verify origin and pending changes. ";
    return { ok: false, reason: prefix + held.reason };
  }
  const notes = line ? [line] : [];
  switch (write.kind) {
    case "landed": return { ok: true, value: { kind: "landed", sha: write.tip, notes } };
    case "unchanged": return { ok: true, value: { kind: "unchanged", notes: [] } };
    case "queued": return { ok: true, value: { kind: "queued", pending: write.pending, notes: [] } };
    case "offline": return { ok: false, reason: "card " + action + " unconfirmed and never queued, verify origin before retrying" };
    default: return { ok: false, reason: writtenReason(write, action) };
  }
}

export async function writeManagedCards(dir: string, request: CardRequest & { generation: string }, deps: Deps): Promise<Result<Written>> {
  const { boardSession } = deps;
  const world = recordWorld(dir, deps);
  const { actor, port, git, now } = world;
  if (!actor || !port || world.identityProblem) return { ok: false, reason: world.identityProblem ?? "card requires a verified board writer and origin" };
  let line: string | undefined;
  const see = (value: string) => { line = value; };
  if (request.action === "card-idea") {
    const facts = world.sessionFacts();
    if (!facts || !isDeepStrictEqual(actor, { ref: facts.ref, host: facts.host }))
      return { ok: false, reason: "Missing card writer." };
    const guarded: BoardSession = { ...boardSession, verifyLease() {
      const held = boardSession.verifyLease();
      const settings = loadSettings(dir);
      const branch = git.out(["branch", "--show-current"]);
      return held.ok && settings.board.record && settings.docs === "main" && branch.ok && branch.value === facts.branch
        && authorName(git) === facts.who ? held : { ok: false, reason: "Card writer or checkout changed." };
    } };
    const plan = ideaCardPlan(request, facts, see);
    const written = await writeRecord(port, withStamp(plan, world.sessionFacts, now), { validate: validateRecordDoc, boardSession: guarded });
    return outcome(written, guarded, "add", line);
  }
  if (request.action === "card-update") {
    const { action, generation, id, fields, cardVersion, expectedTip } = request;
    const intent = readCardIntent({ action: "update", id, fields, ifVersion: cardVersion });
    if (!isCardId(id) || !fullCommit(expectedTip) || !fullCommit(cardVersion) || intent?.action !== "update"
      || !Object.keys(fields).length || !isDeepStrictEqual(request, { action, generation, id, fields, cardVersion, expectedTip })) {
      return { ok: false, reason: "invalid managed card update" };
    }
    const facts = world.sessionFacts();
    const guarded: BoardSession = { ...boardSession, verifyLease() {
      const held = boardSession.verifyLease();
      if (!held.ok) return held;
      const settings = loadSettings(dir);
      const branch = git.out(["branch", "--show-current"]);
      if (!settings.board.record || settings.docs !== "main" || !facts?.branch || !branch.ok || branch.value !== facts.branch
        || authorName(git) !== facts.who) return { ok: false, reason: "card writer or checkout changed" };
      const assignee = fields.assignee;
      if (assignee != null) {
        const match = resolveAssignee(assignee, settings.board.people);
        if ("refused" in match || match.name !== assignee) return { ok: false, reason: "confirm the exact configured card assignee" };
      }
      return held;
    } };
    const ready = guarded.verifyLease();
    if (!ready.ok) return ready;
    const update = updateCardPlan(intent, see);
    const plan: RecordPlan = view => {
      const problem = pinnedCardProblem(view, id, cardVersion, expectedTip);
      return problem ? { refused: problem } : update(view);
    };
    const written = await writeRecord(port, withStamp(plan, world.sessionFacts, now), { validate: validateRecordDoc, boardSession: guarded });
    return outcome(written, guarded, "update", line);
  }
  if (request.action === "card-source") {
    const { action, ...fields } = request;
    const intent = readManagedSource({ ...fields, actor });
    if (!intent || "actor" in request) return { ok: false, reason: "invalid card source request" };
    const settings = loadSettings(dir);
    if (!settings.board.record || settings.docs !== "main") return { ok: false, reason: "card source requires an active board" };
    const { record } = readPlansAt(dir, deps, now);
    if (record.kind !== "read") return { ok: false, reason: record.kind === "newer" ? OLDER_PLUGIN : record.problem ?? "no board record" };
    const problem = dryRun(record.view, managedSourcePlan(intent));
    if (problem) return { ok: false, reason: problem };
    const runners = intent.expectedTip ? {} : managedCardRunners(git, request.generation, dir);
    const write = await sendRecordIntent({ ...world, runners }, MANAGED_SOURCE, intent, managedSourcePlan(intent, see));
    return write ? outcome(write, boardSession, "source", line) : { ok: false, reason: "missing board outbox" };
  }

  const { slug, backlogVersion, covers = [] } = request;
  if (Object.keys(request).some((key) => !["action", "generation", "slug", "backlogVersion", "covers"].includes(key))
    || typeof slug !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)
    || !Array.isArray(covers) || covers.some((ref) => typeof ref !== "string")) {
    return { ok: false, reason: "invalid card import request" };
  }
  const ref = join(BACKLOG_DIR, slug + ".md");
  const file = join(realpathSync(dir), ref);
  const text = selectedBacklog(file, backlogVersion);
  const item = text && parseBacklogItem(file, slug, text);
  if (!item) return { ok: false, reason: "missing, changed or unreadable backlog item" };
  const problem = coverProblems(dir, covers);
  if (problem) return { ok: false, reason: problem };
  if (!world.defaultBranch) return { ok: false, reason: "missing default branch" };
  const base = await boardBase(git, world.defaultBranch, "card import");
  if (!base.ok) return base;
  const intent = backlogCardIntent(item, ref, isoTimestamp(now), covers);
  const origin = { ...intent.origin, actor };
  const plan = importCardPlan({ ...intent, origin }, see);
  const checked: RecordPlan = (view) => {
    const invalid = cardProblems(view).find(({ path }) => path.startsWith(CARDS_FOLDER) || path.startsWith(SOURCES_FOLDER));
    return invalid ? { refused: invalid.path + ": " + invalid.problem } : plan(view);
  };
  const guarded: BoardSession = { ...boardSession, verifyLease() {
    const held = boardSession.verifyLease();
    if (!held.ok) return held;
    return selectedBacklog(file, backlogVersion) === text ? held : { ok: false, reason: "backlog item changed" };
  } };
  const written = await writeRecord(port, withStamp(checked, world.sessionFacts, now), { validate: validateRecordDoc, boardSession: guarded });
  return outcome(written, guarded, "import", line);
}
