import { isRecord } from "../../core/frontmatter";
import { terminalWord } from "../../launch/request";

export function workerToken(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value.trim() === value;
}

export async function scanWorkerPages(
  read: (cursor?: string) => Promise<unknown>, limit: number, visit: (row: Record<string, unknown>) => unknown,
) {
  const cursors = new Set<string>();
  const ids = new Set<string>();
  let cursor: string | undefined;
  for (let count = 0; count < 20; count++) {
    const page = await read(cursor);
    if (!isRecord(page) || !Array.isArray(page.data) || page.data.length > limit) throw Error("invalid worker page");
    for (const row of page.data) {
      if (!isRecord(row)) throw Error("invalid worker row");
      const id = visit(row);
      if (!workerToken(id) || ids.has(id)) throw Error("invalid or duplicate worker row");
      ids.add(id);
    }
    if (page.nextCursor === null) return ids;
    if (!workerToken(page.nextCursor) || cursors.has(page.nextCursor)) throw Error("invalid worker cursor");
    cursor = page.nextCursor;
    cursors.add(cursor);
  }
  throw Error("worker page budget exhausted");
}
