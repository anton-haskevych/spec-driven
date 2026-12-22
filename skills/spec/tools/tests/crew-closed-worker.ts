import { expect } from "bun:test";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readReleased, writeReleased } from "../crew/launch-released";
import { readReservations } from "../crew/machine-participants";

// A close that stopped after its fact, then the same worker once its row is gone too.
export async function refusesClosedWorker(cwd: string, worker: (...args: string[]) => Promise<string>) {
  const common = join(cwd, ".git");
  const row = readReservations(common)?.find(each => each.state === "owned");
  if (row?.state !== "owned") throw Error("missing worker");
  const { reservation: { launchKey, target, run, cwd: lane, source }, session } = row.handle;
  writeReleased(common, { schemaVersion: 1, launchKey, target, run, cwd: lane, source, session: session.id, at: "2026-12-21T14:10:00-08:00" });
  const rows = join(common, "spec-board/crew/reservations.json");
  const refused = async () => {
    for (const args of [["merge-back", "alpha", "--push"], ["phase", "note", "alpha", target.id, "--clear"]])
      await expect(worker(...args)).rejects.toThrow("was closed at 2026-12-21 14:10");
  };
  await refused();
  renameSync(rows, rows + ".aside");
  try {
    await refused();
    await expect(worker("claim", "take", "alpha", target.id)).rejects.toThrow("was closed at 2026-12-21 14:10");
  } finally { renameSync(rows + ".aside", rows); }
  for (const { file } of readReleased(common, session)) rmSync(file);
}
