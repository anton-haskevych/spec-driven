import type { ChangePlanners } from "../record/next-group";
import { blobVersion, parseDoc } from "../record/document";
import { planWrites, type Validate } from "../record/plan-writes";
import type { RecordView } from "../record/view";
import type { SavedChange } from "../record/unsent";

// Versions up to 2.101 kept a change when the answer to its push got lost, and nothing on the board says whose it is. Its
// commit shows it: planned on the board before that commit, the change gives the documents the commit has.

// One commit of the board.
export interface BoardStep {
  // In whole seconds, by the clock of whoever made it.
  second: number;
  // What it changed, with the version after it. Undefined: the document is gone.
  changed: ReadonlyMap<string, string | undefined>;
}

export interface BoardHistory {
  // Every commit from the first one of that second or later, oldest first, and the versions of all documents before them.
  since(second: number): { before: ReadonlyMap<string, string>; steps: readonly BoardStep[] };
  // The text of one version. A board has thousands of documents and hundreds of commits a day, so only what a plan needs
  // is read.
  read(version: string): string;
}

export interface Planning { planners: ChangePlanners; validate: Validate }

type Made = SavedChange & { madeAt: number };

// Which of these changes landed. They come in the order they were made. A commit proves one change, so the same text added
// twice counts twice.
export function landedAmong<C extends Made>(history: BoardHistory, changes: readonly C[], { planners, validate }: Planning): ReadonlySet<C> {
  const landed = new Set<C>(), second = ({ madeAt }: Made) => Math.floor(madeAt / 1000);
  const planned = changes.flatMap((change) => {
    const plan = planners[change.command]?.(change.args, change.actor);
    return plan ? [{ change, plan }] : [];
  });
  if (!planned.length) return landed;
  const { before, steps } = history.since(Math.min(...planned.map(({ change }) => second(change))));
  const board = movingBoard(before, history);
  const tries = planned.map(({ change, plan }) => ({
    change,
    writes: board.remembered((view) => {
      const { ops = [] } = { ops: undefined, ...plan(view) }, written = planWrites(view, ops, validate);
      return written.kind === "planned" ? written.changes.map(({ path, text }) => ({ path, version: text === undefined ? undefined : blobVersion(text) })) : [];
    }),
  }));
  for (const step of steps) {
    const proven = tries.find(({ change, writes }) => {
      if (landed.has(change) || step.second < second(change)) return false;
      const documents = writes();
      return documents.length > 0 && documents.every(({ path, version }) => step.changed.has(path) && step.changed.get(path) === version);
    });
    if (proven) landed.add(proven.change);
    board.apply(step);
  }
  return landed;
}

// The board as it goes from commit to commit.
function movingBoard(before: ReadonlyMap<string, string>, { read }: Pick<BoardHistory, "read">) {
  const versions = new Map(before), texts = new Map<string, string>(), onStep: ((step: BoardStep, isListChanged: boolean) => void)[] = [];
  let paths: readonly string[] | undefined;
  const textOf = (path: string, version: string): string => {
    const text = texts.get(path) ?? read(version);
    texts.set(path, text);
    return text;
  };
  return {
    // Answers again only when something it looked at has changed.
    remembered<T>(work: (view: RecordView) => T): () => T {
      const seen = new Set<string>();
      let isListSeen = false, answer: { value: T } | undefined;
      onStep.push(({ changed }, isListChanged) => {
        if ((isListSeen && isListChanged) || [...changed.keys()].some((path) => seen.has(path))) answer = undefined;
      });
      const view: RecordView = {
        tip: { kind: "absent" },
        paths: () => (isListSeen = true, paths ??= [...versions.keys()].toSorted()),
        version: (path) => (seen.add(path), versions.get(path)),
        doc: (path) => {
          seen.add(path);
          const version = versions.get(path);
          return version === undefined ? undefined : parseDoc(textOf(path, version));
        },
      };
      return () => {
        if (!answer) {
          seen.clear();
          isListSeen = false;
          answer = { value: work(view) };
        }
        return answer.value;
      };
    },
    apply(step: BoardStep): void {
      const isListChanged = [...step.changed].some(([path, version]) => version === undefined || !versions.has(path));
      if (isListChanged) paths = undefined;
      for (const [path, version] of step.changed) {
        texts.delete(path);
        if (version === undefined) versions.delete(path);
        else versions.set(path, version);
      }
      for (const tell of onStep) tell(step, isListChanged);
    },
  };
}
