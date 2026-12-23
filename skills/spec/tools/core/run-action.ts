import { isDeepStrictEqual } from "node:util";

// Carries out what has to happen in the world outside, one step at a time, from whatever row it finds. What is about to
// happen is saved before it happens, so a process that dies leaves a row the next one can go on from.

// One saved row. Only the store knows where it is kept.
export interface RowStore<Row> {
  read(): Row | undefined;
  // Replaces exactly the row the decision was made from, or removes it. One that is gone already counts as removed. A reason
  // means that nothing was saved.
  save(from: Row, to: Row | undefined): string | undefined;
}

// For what must not happen twice: saves the row, then issues at once. A reason means that nothing was issued.
export type Gate<Row> = (to: Row, issue: () => void) => string | undefined;

export type Answer<Row> =
  // No row: there is nothing left to keep.
  | { kind: "next"; row: Row | undefined }
  // Nobody can tell yet, or it is somebody else's turn. The next look goes on from here.
  | { kind: "wait"; reason: string };

export type Step<Row> = (gate: Gate<Row>) => Promise<Answer<Row>>;

// What this row needs next. No step: it is finished.
export type Action<Row> = (row: Row) => Step<Row> | undefined;

export type Ran<Row> =
  | { kind: "finished"; row: Row | undefined }
  | { kind: "waiting"; row: Row; reason: string }
  // Somebody changed the row meanwhile, or the change is not allowed. What is saved counts.
  | { kind: "refused"; reason: string };

export async function runAction<Row extends object>(store: RowStore<Row>, action: Action<Row>): Promise<Ran<Row>> {
  let row = store.read();
  while (row !== undefined) {
    const step = action(row);
    if (!step) return { kind: "finished", row };
    let saved = row;
    const answer = await step((to, issue) => {
      const refused = store.save(saved, to);
      if (refused === undefined) {
        saved = to;
        issue();
      }
      return refused;
    });
    if (answer.kind === "wait") return { kind: "waiting", row: saved, reason: answer.reason };
    if (saved === row && isDeepStrictEqual(answer.row, row)) throw Error("a step that changes nothing has to wait, or it would run forever");
    const refused = answer.row === saved ? undefined : store.save(saved, answer.row);
    if (refused !== undefined) return { kind: "refused", reason: refused };
    row = answer.row;
  }
  return { kind: "finished", row: undefined };
}
