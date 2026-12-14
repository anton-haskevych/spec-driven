import { pageJson } from "../../commands/page";
import type { Result } from "../../core/result";
import { esc } from "../../page/marks";
import type { PageModel } from "../../page/model";
import { cardSheet } from "../../page/render-card";
import { snapshotNow } from "../../page/render-now";
import { planView } from "../../page/render-plan";
import { STYLES } from "../../page/styles";

type RecordSource = "cached" | "published" | "none";

function evidence(model: PageModel, record: RecordSource) {
  const { generatedAt, tip, board: { base, footer } } = model;
  const local = base.mode === "local";
  const cached = base.mode !== "fetched" || record === "cached";
  const warnings = [...(footer.observation ?? [])];
  if (local) warnings.push("Local snapshot. Live sessions, remote claims and PR checks skipped.");
  else {
    if (footer.sessions) warnings.push("Partial session coverage · " + footer.sessions);
    if (footer.prs) warnings.push("PR checks unavailable · " + footer.prs);
  }
  if (footer.unreadable) warnings.push("Unreadable worktrees · " + footer.unreadable);
  if (footer.unknownBase) warnings.push("Worktrees with unknown base · " + footer.unknownBase);
  if (footer.duplicates.length) warnings.push("Duplicate specs · " + footer.duplicates.join(", "));
  const coverage = local ? "skipped" : footer.sessions ? "partial" : "complete";
  return { readOnly: true, generatedAt, base, record, tip, coverage, warnings, cached };
}

export function renderPageSnapshot(model: PageModel, record: RecordSource, json: boolean, card?: string): Result<string> {
  const snapshot = evidence(model, record);
  if (json) return { ok: true, value: pageJson(model, card, snapshot) };
  const { generatedAt, base, tip, warnings } = snapshot;
  const now = new Date(generatedAt);
  const cards = card ? model.cards.filter(row => row.id === card) : model.cards;
  if (card && !cards.length) return { ok: false, reason: "no card " + card + " on the board" };
  const title = "Board snapshot · " + model.repo;
  const source = (base.mode === "fetched" ? "Published" : "Cached") + " base · origin/" + base.branch + " at " + base.sha.slice(0, 12);
  const board = tip ? "Board record " + record + " at " + tip.slice(0, 12) : model.notice;
  const notes = [board, ...warnings].filter(Boolean).map(line => '<p class="notice">' + esc(line!) + "</p>").join("");
  const screens = card ? "" : "<h2>Now</h2>" + snapshotNow(model, now) + "<h2>Plan</h2>" + planView(model, now, true);
  const sheets = cards.map(row => cardSheet(model, row, now, true)).join("");
  return { ok: true, value: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${esc(title)}</title><style>${STYLES}
.sheet {border-top: 1px solid var(--line); margin-top: 2rem} .sheet:target {outline: 2px solid var(--move)}
</style></head><body><main class="body"><h1>${esc(title)}</h1>
<p>Read only · ${esc(generatedAt)}</p><p>${esc(source)}</p>
<p class="fine">Worktree activity includes local changes.</p>${notes}${screens}${sheets}</main></body></html>` };
}
