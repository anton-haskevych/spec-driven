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
import { archiveFiles } from "./upkeep-archives";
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
  imported?: string[];
  archives?: Stayed[];
  problem?: string;
}

export async function boardUpkeep(input: Upkeep): Promise<UpkeepReport> {
  const { git, port, branch, authorized } = input;
  const report: UpkeepReport = { moved: [], finished: [], stayed: [], pending: [] };
  let attempted: string[] = [];
  let imports: ReturnType<typeof upkeepBatch>["imports"] = [];
  let needsLanding = false;
  const result = await writeRecord(port, async view => {
    const base = boardBase(git, branch, "board upkeep");
    if (!base.ok || !enabled(base.value.docs) || !authorized()) return { refused: "upkeep unavailable" };
    const { docs, tip } = base.value;
    const held = await heldPlans(git, input.asyncRunner, tip);
    const blocked = held.ok ? held.value : new Map(docs.specs().map(folder => [folder.name, held.reason]));
    const choices = upkeepChoices(docs, view, blocked, input.now());
    const batch = upkeepBatch(view, choices);
    attempted = batch.joined;
    imports = batch.imports;
    needsLanding = !!(choices.banners.length || attempted.length || imports.length || batch.prior.length);
    report.archives = batch.prior.map(({ name }) => ({ spec: name, reason: "archive awaiting verification" }));
    report.pending = choices.pending;
    report.stayed = batch.stayed;
    if (!batch.ops.length) return { unchanged: true };
    const latest = pinDefault(git, branch);
    if (!latest.ok || latest.value !== tip || !authorized()) return { refused: "source or writer changed" };
    return batch;
  }, { validate: validateRecordDoc, maxOps: JOIN_MAX_OPS, snapshot: true });
  if (result.kind === "landed") {
    report.moved = attempted;
    report.imported = imports.map(item => item.id);
    report.archives?.push(...imports.map(item => ({ spec: item.name, reason: "archive awaiting publication" })));
  }
  if (result.kind === "refused" || result.kind === "failed" || result.kind === "offline") return { ...report, problem: result.reason };
  if (result.kind === "invalid" || result.kind === "conflict") return { ...report, problem: "board write rejected" };
  return needsLanding ? publishFiles(input, report) : report;
}

interface Published { banners: string[]; archives: string[] }

async function publishFiles(input: Upkeep, report: UpkeepReport) {
  const { git, branch } = input;
  for (const spec of report.moved) report.pending.push({ spec, reason: "banner awaiting publication" });
  const landing = await landOnMain<Published>(git, branch, docs => fileEdits(input, docs, report));
  if (landing.kind === "failed") {
    const latest = boardBase(git, branch, "file recovery");
    if (latest.ok) await fileEdits(input, latest.value.docs, report);
  }
  if (landing.kind === "failed" || landing.kind === "refused") report.problem = landing.reason;
  if (landing.kind === "landed") {
    report.archives = report.archives?.filter(item => !landing.landed.archives.includes(item.spec));
    report.pending = report.pending.filter(item => !landing.landed.banners.includes(item.spec));
    report.finished = landing.landed.banners.filter(name => !report.moved.includes(name));
  }
  return report;
}

function enabled(docs: CommittedDocs) {
  const { settings, problems } = publishedSettings(docs);
  return !problems.length && settings.board.record && settings.docs === "main";
}

async function fileEdits(input: Upkeep, docs: CommittedDocs, report: UpkeepReport): Promise<MainEditPlan<Published>> {
  const { git, port, authorized } = input;
  if (!enabled(docs) || !authorized()) return { kind: "refused", reason: "upkeep unavailable" };
  const held = await heldPlans(git, input.asyncRunner, docs.commit);
  const blocked = held.ok ? held.value : new Map(docs.specs().map(folder => [folder.name, held.reason]));
  const tip = port.fetchTip();
  if (tip.kind !== "at") return { kind: "refused", reason: "Cannot confirm the board" };
  const read = readRecordSnapshot(port, tip.sha);
  if (!read.ok) return { kind: "refused", reason: read.reason };
  const view = read.value;
  if (view.version(META_PATH) && (recordLayout(view) ?? Infinity) > BOARD_LAYOUT)
    return { kind: "refused", reason: "Cannot read the board layout" };
  const choices = upkeepChoices(docs, view, blocked, input.now());
  const batch = upkeepBatch(view, choices);
  const next = [...batch.joined, ...batch.imports.map(item => item.name)];
  report.stayed = [...batch.stayed, ...next.map(spec => ({ spec, reason: "next batch" }))];
  report.pending = choices.pending;
  const edits = bannerFiles(git, docs, choices.banners, report);
  const { files: archives, pending, imported } = archiveFiles(git, docs, view, batch.prior);
  report.archives = pending;
  report.imported = [...new Set([...(report.imported ?? []), ...imported])];
  if (!edits.length && !archives.length) return { kind: "unchanged", reason: "no files ready" };
  if (!authorized()) return { kind: "refused", reason: "writer changed" };
  return { kind: "write", message: "[board] Publish board moves", files: [...edits, ...archives],
    removes: archives.map(edit => edit.remove),
    landed: { banners: edits.map(edit => edit.spec), archives: archives.map(edit => edit.name) } };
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
