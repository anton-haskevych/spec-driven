import { readCardDoc, type CardDoc } from "../cards/card-doc";
import { parseDoc } from "./document";
import { readBlobBatch } from "./ref";
import { automaticImport, IMPORT_TRAILERS } from "./event-rules";
import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import type { RecordView } from "./view";

const local = { env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_ALLOW_PROTOCOL: "" } };

export type ImportEvidence = { version: string; automatic?: boolean } | { legacy: CardDoc };

export function importHistory(git: Git, view: RecordView, ids: readonly string[]) {
  const versions = new Map<string, ImportEvidence>();
  if (!ids.length || view.tip.kind !== "at" || !fullCommit(view.tip.sha)) return versions;
  const paths = ids.flatMap(id => [cardDocPath(id), sourceDocPath(id, "a")]);
  const log = git.run(["log", "--root", "--first-parent", "--no-renames", "--diff-filter=A", "--raw", "--no-abbrev", "-z",
    "--format=%x1e%s%x1f" + IMPORT_TRAILERS, view.tip.sha, "--",
    ...paths.map(path => ":(top,literal)" + path)], local);
  if (log.code || log.stderr) return versions;
  return creationEvidence(git, view, ids, log.stdout);
}

function creationEvidence(git: Git, view: RecordView, ids: readonly string[], log: string) {
  const versions = new Map<string, ImportEvidence>();
  const legacy = new Map<string, string>();
  const created = new Set<string>();
  for (const entry of log.split("\x1e").slice(1)) {
    const [header, ...rows] = entry.split("\0");
    const [subject, trailers] = header!.split("\x1f");
    const added = addedBlobs(rows);
    for (const id of ids) {
      const card = added.get(cardDocPath(id));
      const path = sourceDocPath(id, "a");
      if (!card && !added.has(path)) continue;
      if (created.has(id)) {
        versions.delete(id);
        legacy.delete(id);
        continue;
      }
      created.add(id);
      if (!card || !added.has(path) || added.get(path) !== view.version(path)) continue;
      const matches = trailers?.split(",").filter(line => line.split(" ")[0] === id) ?? [];
      const version = matches[0]?.slice(id.length + 1);
      if (matches.length === 1 && version && /^[a-f0-9]{40}$/.test(version)) versions.set(id, { version, automatic: automaticImport(subject ?? "") });
      else if (trailers === "" && subject === "record: card add " + id) legacy.set(id, card);
    }
  }
  const texts = readBlobBatch(git, [...legacy.values()], local.env);
  if (texts.ok) for (const [id, blob] of legacy) {
    const card = readCardDoc(parseDoc(texts.value.get(blob) ?? "")).doc;
    if (card?.id === id) versions.set(id, { legacy: card });
  }
  return versions;
}

function addedBlobs(rows: string[]) {
  const added = new Map<string, string>();
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const blob = /^:000000 100644 0+ ([a-f0-9]+) A$/.exec(rows[i]!.trim())?.[1];
    if (blob) added.set(rows[i + 1]!, blob);
  }
  return added;
}
