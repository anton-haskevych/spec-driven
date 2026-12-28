import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { holding } from "../hub/lease";
import { processGone } from "../core/pid-file";
import { inHub, read } from "../hub/open";

export function wakeDocuments(project: string, start: (project: string) => void = spawnDocuments) {
  const left = inHub(hub =>
    read(hub, db => {
      const owner = holding(db, "documents " + project, Date.now());
      if (owner && !processGone(owner.holder)) return false;
      return db
        .query(
          `SELECT 1 FROM document_saves WHERE project=?1
    AND held=0 AND (landed IS NULL OR cleanup IS NOT NULL)
    UNION ALL SELECT 1 FROM document_starts WHERE project=?1 AND result IS NULL`,
        )
        .get(project);
    }),
  );
  if (!left.ok || !left.value) return;
  start(project);
}

function spawnDocuments(project: string) {
  if (process.env.NODE_ENV === "test") return;
  Bun.spawn([process.execPath, join(import.meta.dir, "../commands/document-main.ts"), project], {
    cwd: import.meta.dir,
    env: backgroundEnv(),
    detached: true,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  }).unref();
}
