import { parseFrontmatter } from "../core/frontmatter";
import { isoTimestamp } from "../core/schedule";
import type { CommittedDocs, SpecDocs } from "../core/spec-docs";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { hasFinishedStatus } from "../graph/nodes";
import { specFieldsFrom } from "../graph/spec-fields";
import type { RecordView } from "../record/view";
import { isRecent, readSessions } from "../sessions/list";
import { SESSIONS_FOLDER } from "../sessions/session-doc";
import { EXPORTED, hasBoardBanner } from "./banner";
import { planJoin, type JoinPlan } from "./join";
import { unjoinedPath } from "./kinds";
import { planSourceOf, planWriteProblem } from "./read-plans";
import type { JoinedPlan } from "./state-source";
import { copyFromFiles } from "./upgrade-read";

export interface Stayed {
  spec: string;
  reason: string;
}

function sessionHolds(view: RecordView, now: Date) {
  const sessions = readSessions(view);
  const unreadable = sessions.length !== view.paths().filter(path => path.startsWith(SESSIONS_FOLDER)).length;
  const active = new Set(sessions.filter(doc => isRecent(doc, now)).map(doc => doc.spec));
  return (name: string) => unreadable ? "unreadable session" : active.has(name) ? "live session" : undefined;
}

export function upkeepChoices(docs: CommittedDocs, view: RecordView, held: ReadonlyMap<string, string>, now: Date) {
  const plans = planSourceOf({ kind: "read", live: true, view });
  const joins: JoinPlan[] = [], banners: JoinedPlan[] = [], stayed: Stayed[] = [], pending: Stayed[] = [];
  const session = sessionHolds(view, now);
  const seen = new Set<string>();
  for (const folder of docs.specs()) {
    const spec = folder.name;
    if (seen.has(spec)) continue;
    seen.add(spec);
    const progress = folder.read("progress.md");
    const joined = plans.joined(spec);
    if (progress === undefined || (joined && hasBoardBanner(progress))) continue;
    const root = folder.read("CLAUDE.md") ?? "";
    if (!joined && hasFinishedStatus(specFieldsFrom(root, plans.fields(spec)))) continue;
    const reason = (docs.named(spec).length !== 1 ? "ambiguous folder" : undefined)
      ?? (parseFrontmatter(root).kind === "invalid" ? "unreadable CLAUDE.md" : undefined)
      ?? held.get(spec) ?? session(spec) ?? planWriteProblem(docs, plans, spec);
    if (reason) (joined ? pending : stayed).push({ spec, reason });
    else if (joined) banners.push(joined);
    else if (view.version(unjoinedPath(spec)) || progress.split("\n").includes(EXPORTED))
      stayed.push({ spec, reason: "deliberately exported" });
    else {
      const plan = publishedJoin(folder, docs.commit, now);
      if ("refused" in plan) stayed.push({ spec, reason: plan.refused });
      else if (plan.left.length) stayed.push({ spec, reason: plan.left.join("; ") });
      else joins.push(plan);
    }
  }
  return { joins, banners, stayed, pending, docs, at: isoTimestamp(now) };
}

function publishedJoin(folder: SpecDocs, head: string, now: Date) {
  return planJoin({
    spec: folder.name, base: { tree: "default branch", head, state: loadSpecStateFromFiles(folder) },
    joinedAt: isoTimestamp(now), trees: [], onBase: folder.has,
    copy: phases => copyFromFiles(folder.read, folder.name, phases, undefined),
  });
}
