import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import type { RecordView } from "./view";

const local = { env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_ALLOW_PROTOCOL: "" } };

export function importHistory(git: Git, view: RecordView, ids: readonly string[]) {
  const versions = new Map<string, string>();
  if (!ids.length || view.tip.kind !== "at" || !fullCommit(view.tip.sha)) return versions;
  const paths = ids.flatMap(id => [cardDocPath(id), sourceDocPath(id, "a")]);
  const log = git.run(["log", "--root", "--first-parent", "--no-renames", "--diff-filter=A", "--raw", "--no-abbrev", "-z",
    "--format=%x1e%s%x1f%(trailers:key=Backlog-Blob,valueonly,separator=%x2C)", view.tip.sha, "--",
    ...paths.map(path => ":(top,literal)" + path)], local);
  if (log.code || log.stderr) return versions;
  const created = new Set<string>();
  for (const entry of log.stdout.split("\x1e").slice(1)) {
    const [header, ...rows] = entry.split("\0");
    const [, trailers] = header!.split("\x1f");
    const added = addedBlobs(rows);
    for (const id of ids) {
      const card = added.get(cardDocPath(id));
      const path = sourceDocPath(id, "a");
      if (!card && !added.has(path)) continue;
      if (created.has(id)) {
        versions.delete(id);
        continue;
      }
      created.add(id);
      if (!card || !added.has(path) || added.get(path) !== view.version(path)) continue;
      const matches = trailers?.split(",").filter(line => line.startsWith(id + " ")) ?? [];
      const version = matches[0]?.split(" ")[1];
      if (matches.length === 1 && version && /^[a-f0-9]{40}$/.test(version)) versions.set(id, version);
    }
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
