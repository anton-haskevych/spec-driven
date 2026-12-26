import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { Env } from "../core/env";
import { crewStore } from "../crew/crew-store";
import { isSession } from "../crew/rules/crews";
import { ownSessionId } from "../sessions/own";
import { fromHub } from "../workspaces/clone-hub";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import type { Hub } from "../hub/open";
import type { UpkeepReport } from "./board-upkeep";
import type { Stayed } from "./upkeep-choices";

function reasons(items: readonly Stayed[]) {
  const names = items.slice(0, 6).map(({ spec, reason }) =>
    spec.slice(0, 60) + " (" + reason.split("“")[0]!.trim().replace(/\s+/g, " ").slice(0, 100) + ")");
  if (items.length > names.length) names.push("and " + (items.length - names.length) + " more");
  return names.join(", ");
}

function fileReport({ stayed, pending, finished }: UpkeepReport) {
  const lines: string[] = [];
  if (finished.length) lines.push(finished.length + (finished.length === 1 ? " banner landed." : " banners landed."));
  if (pending.length) lines.push("On the board, banner pending: " + reasons(pending));
  if (stayed.length) lines.push(stayed.length + " stayed: " + reasons(stayed));
  return lines.join(" ");
}

// First load has no incremental events. Keep its confirmed moves too.
export function rememberUpkeep(hub: Hub, project: string, report: UpkeepReport) {
  return change(hub, db => {
    const events: NewEvent[] = [];
    const moved = db.query("SELECT 1 FROM events WHERE project = ? AND kind = 'plan-moved' AND spec = ? LIMIT 1");
    for (const spec of report.moved) {
      if (!moved.get(project, spec)) events.push({ project, kind: "plan-moved", spec, text: "Moved to the board" });
    }
    const text = fileReport(report);
    const last = db.query<{ text: string }, [string]>(
      "SELECT text FROM events WHERE project = ? AND kind = 'upkeep-result' ORDER BY seq DESC LIMIT 1").get(project);
    if (text !== (last?.text ?? "")) events.push({ project, kind: "upkeep-result", text });
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

export function takeUpkeep(hub: Hub, project: string): string | undefined {
  const result = change(hub, db => {
    const rows = db.query<{ kind: string; spec: string; text: string }, [string]>(
      "SELECT kind, spec, text FROM events WHERE project = ? AND kind IN ('plan-moved','upkeep-result') AND told_at IS NULL ORDER BY seq").all(project);
    if (rows.length) db.run("UPDATE events SET told_at = ? WHERE project = ? AND kind IN ('plan-moved','upkeep-result') AND told_at IS NULL",
      [Date.now(), project]);
    const count = new Set(rows.filter(row => row.kind === "plan-moved").map(row => row.spec)).size;
    const files = rows.findLast(row => row.kind === "upkeep-result")?.text;
    const moved = count ? "Moved to the board: " + count + (count === 1 ? " spec." : " specs.") : "";
    return { ok: true, value: [moved, files].filter(Boolean).join(" ") || undefined, events: "bookkeeping" };
  });
  return result.ok ? result.value : undefined;
}

export function withUpkeepNotice(text: string, dir: string, deps: { runner: Runner; env: Env }) {
  const notice = fromHub(gitAt(dir, deps.runner), (hub, project) => {
    const own = ownSessionId(deps.env);
    if (own && crewStore(hub).read().workers.some(worker => worker.run && isSession(worker, own))) return;
    return takeUpkeep(hub, project);
  });
  return notice ? text + "\n" + notice : text;
}
