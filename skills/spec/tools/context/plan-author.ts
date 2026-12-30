import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { readSpecDoc, type SpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import type { PlanSource } from "../plan/read-plans";
import { completePlan, type JoinedPlan } from "../plan/state-source";
import { isPlainObject, parseDoc } from "../record/document";
import { currentSpecLayout } from "../record/layout";
import { isGoodToShow } from "../record/read";
import { gitRecordPort } from "../record/ref";
import { viewOfTexts, type RecordView } from "../record/view";
import { sessionLabel } from "../sessions/label";
import { readSessionDoc, SESSIONS_FOLDER, sessionDocPath } from "../sessions/session-doc";
import { canStamp } from "../sessions/stamp";

interface Change { path: string; before: string; after: string; kind: string }

// Bound the walk itself, not just the number of path matches. Never follow a
// moving tracking ref, a local replacement or a lazy fetch for missing history.
export function planAuthorLine(dir: string, runner: Runner, plans: PlanSource, name: string): string | undefined {
  const { record, pending } = plans;
  if (pending || record.kind !== "read" || !isGoodToShow(record) || record.view.tip.kind !== "at") return;
  const tip = record.view.tip.sha;
  const plan = plans.joined(name);
  if (!plan || !completePlan(plan, name) || !currentSpecLayout(plan.spec.layout) || !fullCommit(tip)
    || !Number.isSafeInteger(plan.spec.planVersion) || plan.spec.planVersion < 2) return;

  const git = gitAt(dir, { run: (args, opts) => runner.run(args, {
    ...opts, timeoutMs: 1500, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
  }) });
  const log = git.run(["log", "--first-parent", "--max-count=32", "--no-color", "--no-notes", "--no-show-signature",
    "--no-renames", "--no-abbrev", "--raw", "--format=%H%x00%P%x00%an%x00%cn%x00%s", tip, "--"]);
  if (log.code || log.stderr) return;
  let expected = tip;
  const later: string[] = [];
  for (const entry of log.stdout.split(/\n(?=[a-f0-9]+\0)/)) {
    const [header, ...rows] = entry.split("\n");
    const [sha, parent, author, committer, subject] = header?.split("\0") ?? [];
    if (sha !== expected || !parent || !fullCommit(parent)) return;
    expected = parent;
    const changes: Change[] = [];
    for (const row of rows) {
      if (!row) continue;
      const match = /^:\d{6} \d{6} ([a-f0-9]+) ([a-f0-9]+) ([AMD])\t(.+)$/.exec(row);
      if (!match) return;
      const [, before, after, kind, path] = match;
      if (!path || !kind || !before || !after || !fullCommit(before) || !fullCommit(after)) return;
      changes.push({ before, after, kind, path });
    }
    const spec = changes.find(change => change.path === specDocPath(name));
    const phase = changes.find(change => change.path.startsWith(`specs/${name}/phases/`));
    if (!phase) {
      // A focus/owner update can rewrite spec.json without changing the plan.
      if (spec && spec.kind !== "M") return;
      if (spec) later.push(spec.before);
      continue;
    }
    // Never search past an unproven change for a more convenient author.
    const stamp = changes.find(change => change.path.startsWith(SESSIONS_FOLDER));
    if (!author || author !== committer || subject !== `record: task ${name} (plan v${plan.spec.planVersion})`
      || changes.length !== 3 || !stamp || stamp.kind === "D" || spec?.kind !== "M" || phase.kind !== "M") return;
    return taskAuthor(git, record.view, plan, author, spec, phase, stamp, later);
  }
}

function samePlan(value: unknown, spec: SpecDoc) {
  const doc = readSpecDoc(value).doc;
  return doc?.name === spec.name && doc.layout === spec.layout && doc.planVersion === spec.planVersion
    && doc.joinedFrom === spec.joinedFrom && doc.joinedAt === spec.joinedAt && isDeepStrictEqual(doc.phases, spec.phases);
}

function taskAuthor(git: Git, view: RecordView, plan: JoinedPlan, author: string, spec: Change, phase: Change, stamp: Change, later: string[]) {
  const { name, planVersion } = plan.spec;
  const current = plan.phases.find(doc => phaseDocPath(name, doc.id) === phase.path);
  if (!current || view.version(phase.path) !== phase.after) return;
  const versions = [spec.before, spec.after, phase.before, stamp.after, ...later];
  if (stamp.kind === "M") versions.push(stamp.before);
  const blobs = gitRecordPort(git)?.readBlobs([...new Set(versions)]);
  if (!blobs?.ok) return;
  const read = (id: string) => parseDoc(blobs.value.get(id) ?? "");
  const prior = readSpecDoc(read(spec.before)).doc;
  if (!prior || prior.planVersion !== planVersion - 1 || !samePlan(read(spec.after), plan.spec)
    || !isDeepStrictEqual({ ...prior, planVersion }, readSpecDoc(read(spec.after)).doc)
    || later.some(id => !samePlan(read(id), plan.spec))) return;
  const old = readPhaseDoc(read(phase.before)).doc;
  if (!old || !isDeepStrictEqual({ ...old, tasks: current.tasks }, current)
    || isDeepStrictEqual(old.tasks.map(t => [t.id, t.text]), current.tasks.map(t => [t.id, t.text]))) return;

  const raw = read(stamp.after);
  if (!isPlainObject(raw) || "version" in raw || "schemaVersion" in raw || raw.who !== author || author === "unknown") return;
  const doc = readSessionDoc(raw).doc;
  if (!doc || doc.spec !== name || doc.planVersion !== planVersion || sessionDocPath(doc.ref) !== stamp.path
    || !Number.isFinite(Date.parse(doc.lastWriteAt))) return;
  const previous = new Map<string, string>();
  if (stamp.kind === "M") previous.set(stamp.path, blobs.value.get(stamp.before) ?? "");
  if (!canStamp(viewOfTexts(previous, view.tip), doc, new Date(doc.lastWriteAt))) return;
  const { source, id } = doc.ref;
  if ([author, doc.host, source.key, id].some(text => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(text))) return;
  return `Last plan change: v${planVersion} by ${author} on ${doc.host} · ${source.runtime}/${source.key} · ${sessionLabel(undefined, id)}`;
}
