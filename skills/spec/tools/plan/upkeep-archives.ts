import { importProblem } from "../cards/backlog-origin";
import type { SourceDoc } from "../cards/source-doc";
import { BACKLOG_DIR, CLOSED_DIR, type BacklogItem, backlogNewline } from "../backlog/items";
import type { Git } from "../core/git";
import type { CommittedDocs } from "../core/spec-docs";
import { PUBLISHED_OBJECTS } from "../mainline/committed-files";
import { importHistory } from "../record/import-history";
import type { RecordView } from "../record/view";
import type { Stayed } from "./upkeep-choices";

export interface ArchiveCandidate { name: string; text: string; item: BacklogItem; origin: SourceDoc }
const closed = BACKLOG_DIR + "/" + CLOSED_DIR;

function occupiedNames(git: Git, docs: CommittedDocs) {
  const root = docs.prefix + closed;
  const result = git.run(["--literal-pathspecs", "ls-tree", "-r", "-t", "--full-tree", "-z", docs.commit, "--", root], PUBLISHED_OBJECTS);
  if (result.code || result.stderr) return;
  const rows = result.stdout.split("\0");
  if (rows.pop() !== "") return;
  const names = new Set<string>();
  for (const row of rows) {
    const [, mode, path] = /^(\d+) (?:tree|commit|blob) [a-f0-9]+\t(.+)$/s.exec(row) ?? [];
    if (!path || path.includes("\uFFFD")) return;
    if (mode === "040000" && (path === root || root.startsWith(path + "/"))) continue;
    if (!path.startsWith(root + "/")) return;
    names.add(path.slice(root.length + 1).split("/")[0]!);
  }
  return names;
}

function reserve(names: Set<string>, name: string) {
  let chosen = name;
  for (let i = 2; names.has(chosen); i++) chosen = name.slice(0, -3) + "-" + i + ".md";
  names.add(chosen);
  return closed + "/" + chosen;
}

function resolved(text: string, id: string) {
  const lines = text.split("\n");
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  return lines.slice(0, end).join("\n") + "\nresolution: card " + id + backlogNewline(text) + lines.slice(end).join("\n");
}

export function archiveFiles(git: Git, docs: CommittedDocs, view: RecordView, candidates: ArchiveCandidate[]) {
  const pending: Stayed[] = [], imported: string[] = [];
  if (!candidates.length) return { files: [], pending, imported };
  const names = occupiedNames(git, docs);
  const versions = importHistory(git, view, candidates.map(file => file.origin.card));
  const files = candidates.flatMap(({ origin, text, name, item }) => {
    const id = origin.card;
    const evidence = versions.get(id);
    if (evidence && "version" in evidence && evidence.automatic) imported.push(id);
    const reason = importProblem(item, origin, evidence) ?? (!names ? "cannot verify archive destinations" : undefined);
    pending.push({ spec: name, reason: reason ?? "archive awaiting publication" });
    if (reason || !names) return [];
    return [{ name, remove: item.file, file: reserve(names, name), text: resolved(text, id) }];
  });
  return { files, pending, imported };
}
