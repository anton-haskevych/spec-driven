import type { Git } from "../core/git";
import { landOnMain, type MainEditPlan } from "../core/land-on-main";
import type { AsyncRunner } from "../core/run";
import type { CommittedDocs } from "../core/spec-docs";
import { documentsAt } from "../mainline/main-documents";
import { publishedSettings } from "../playbook/settings";
import { pinDefault } from "../publish/snapshot";
import type { RecordPort } from "../record/ref";
import { readRecordSnapshot, recordLayout } from "../record/view";
import { BOARD_LAYOUT, META_PATH } from "../record/layout";
import { writeRecord } from "../record/write";
import { boardBase } from "./board-base";
import { validateRecordDoc } from "./kinds";
import { checkedBanner } from "./land-banner";
import { JOIN_MAX_OPS } from "./new-spec";
import { upkeepBatch } from "./upkeep-batch";
import { upkeepChoices, type Stayed } from "./upkeep-choices";
import { heldPlans } from "./upkeep-holders";
import type { JoinedPlan } from "./state-source";

interface Upkeep {
  git: Git;
  port: RecordPort;
  branch: string;
  asyncRunner: AsyncRunner;
  now(): Date;
  authorized(): boolean;
}

export interface UpkeepReport {
  moved: string[];
  finished: string[];
  stayed: Stayed[];
  pending: Stayed[];
  problem?: string;
}

export async function boardUpkeep(input: Upkeep): Promise<UpkeepReport> {
  const { git, port, branch, authorized } = input;
  const report: UpkeepReport = { moved: [], finished: [], stayed: [], pending: [] };
  let attempted: string[] = [];
  let needsBanners = false;
  const result = await writeRecord(port, async view => {
    const base = boardBase(git, branch, "board upkeep");
    if (!base.ok || !enabled(base.value.docs) || !authorized()) return { refused: "upkeep unavailable" };
    const { docs, tip } = base.value;
    const held = await heldPlans(git, input.asyncRunner, tip);
    const blocked = held.ok ? held.value : new Map(docs.specs().map(folder => [folder.name, held.reason]));
    const choices = upkeepChoices(docs, view, blocked, input.now());
    const batch = upkeepBatch(view, choices);
    attempted = batch.joined;
    needsBanners = choices.banners.length > 0 || attempted.length > 0;
    report.pending = choices.pending;
    report.stayed = batch.stayed;
    if (!batch.ops.length) return { unchanged: true };
    const latest = pinDefault(git, branch);
    if (!latest.ok || latest.value !== tip || !authorized()) return { refused: "source or writer changed" };
    return batch;
  }, { validate: validateRecordDoc, maxOps: JOIN_MAX_OPS, snapshot: true });
  if (result.kind === "landed") report.moved = attempted;
  if (result.kind === "refused" || result.kind === "failed" || result.kind === "offline") return { ...report, problem: result.reason };
  if (result.kind === "invalid" || result.kind === "conflict") return { ...report, problem: "board write rejected" };
  if (!needsBanners) return report;
  for (const spec of report.moved) report.pending.push({ spec, reason: "banner awaiting publication" });
  const landing = await landOnMain<string[]>(git, branch, docs => bannerEdits(input, docs, report));
  if (landing.kind === "failed") {
    const latest = boardBase(git, branch, "banner recovery");
    if (latest.ok) await bannerEdits(input, latest.value.docs, report);
  }
  if (landing.kind === "failed" || landing.kind === "refused") report.problem = landing.reason;
  if (landing.kind === "landed") {
    report.pending = report.pending.filter(item => !landing.landed.includes(item.spec));
    report.finished = landing.landed.filter(name => !report.moved.includes(name));
  }
  return report;
}

function enabled(docs: CommittedDocs) {
  const { settings, problems } = publishedSettings(docs);
  return !problems.length && settings.board.record && settings.docs === "main";
}

async function bannerEdits(input: Upkeep, docs: CommittedDocs, report: UpkeepReport): Promise<MainEditPlan<string[]>> {
  const { git, port, authorized } = input;
  if (!enabled(docs) || !authorized()) return { kind: "refused", reason: "upkeep unavailable" };
  const held = await heldPlans(git, input.asyncRunner, docs.commit);
  if (!held.ok) return { kind: "refused", reason: held.reason };
  const tip = port.fetchTip();
  if (tip.kind !== "at") return { kind: "refused", reason: "Cannot confirm the board" };
  const read = readRecordSnapshot(port, tip.sha);
  if (!read.ok) return { kind: "refused", reason: read.reason };
  const view = read.value;
  if (view.version(META_PATH) && (recordLayout(view) ?? Infinity) > BOARD_LAYOUT)
    return { kind: "refused", reason: "Cannot read the board layout" };
  const choices = upkeepChoices(docs, view, held.value, input.now());
  const batch = upkeepBatch(view, choices);
  report.stayed = [...batch.stayed, ...batch.joined.map(spec => ({ spec, reason: "next batch" }))];
  report.pending = choices.pending;
  const edits = bannerFiles(git, docs, choices.banners, report);
  if (!edits.length) return { kind: "unchanged", reason: "no banners ready" };
  if (!authorized()) return { kind: "refused", reason: "writer changed" };
  return { kind: "write", message: "[board] Move file plans to the board", files: edits, landed: edits.map(edit => edit.spec) };
}

function bannerFiles(git: Git, docs: CommittedDocs, plans: JoinedPlan[], report: UpkeepReport) {
  const sources = new Map<string, CommittedDocs | undefined>([[docs.commit, docs]]);
  return plans.flatMap(plan => {
    const { name: spec, joinedFrom } = plan.spec;
    if (!sources.has(joinedFrom)) {
      const original = documentsAt(git, joinedFrom);
      sources.set(joinedFrom, original.ok ? original.value : undefined);
    }
    const folders = sources.get(joinedFrom)?.named(spec);
    const folder = docs.named(spec)[0]!;
    const edit = checkedBanner(folder, plan, folders?.length === 1 ? folders[0] : undefined);
    if ("reason" in edit) {
      report.pending.push({ spec, reason: edit.reason });
      return [];
    }
    if (edit.kind === "unchanged") return [];
    report.pending.push({ spec, reason: "banner awaiting publication" });
    return [{ spec, file: folder.path + "/progress.md", text: edit.text }];
  });
}
