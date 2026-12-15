import { sameSession, sameSource } from "../../../../runtime/identity";
import type { RuntimeSession, SessionRef } from "../../../../runtime/sessions";

export function workerHelper(row: RuntimeSession, root: SessionRef, cwd: string): boolean {
  return !!row.parent && !row.continuation && row.cwd === cwd && sameSession(row.parent, root)
    && sameSource(row.ref.source, root.source) && !sameSession(row.ref, root) && !/\b(execute|babysit)\b/.test(row.name ?? "");
}
