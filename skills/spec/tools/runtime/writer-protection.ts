import { lstatSync } from "node:fs";
import { join } from "node:path";

export function writerFloorRefusal(dir: string): string | undefined {
  const uncertain = "cannot verify repository writer protection";
  try {
    const state = lstatSync(dir, { throwIfNoEntry: false });
    if (!state) return;
    if (!state.isDirectory()) return uncertain;
    if (lstatSync(join(dir, "writer-floor.json"), { throwIfNoEntry: false })) {
      return "repository requires a verified managed writer";
    }
  } catch {
    return uncertain;
  }
}
