import { readPhaseDoc } from "../plan/docs/phase-doc";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { phaseShapes } from "../plan/plan-diff";
import { partOf, replacedBy, type DocShape, type Replaced, type Shapes } from "../plan/replaced-rules";
import type { DocumentVersion, RecordHistory } from "../record/confirmed";
import { parseDoc } from "../record/document";
import type { Told } from "../record/event-rules";
import type { Group } from "../record/next-group";
import type { UnsentChange } from "../record/unsent";
import { viewWith } from "../record/view";
import { crewId } from "../runtime/identity";

type Sent = Group["send"][number];
type Author = Pick<DocumentVersion, "person" | "bySession">;

const MOST = 500;

// Whom the commit of each change in this push tells something: its author and those whose words it replaced without having
// seen them, and its author again about what it left out. `tip`: the board all of it goes on top of.
export function whoIsTold(send: readonly Sent[], tip: string, history: () => Pick<RecordHistory, "versions">): Told[][] {
  return send.map((each, index) => {
    const { change, changes, before, said } = each, self = sessionOf(change), { madeOn } = change;
    const left = self ? said.map(({ text, ...where }) => ({ to: self, ...where, text: text.charAt(0).toUpperCase() + text.slice(1) })) : [];
    if (!madeOn) return left;
    const after = viewWith(before, changes), paths = [...new Set([...Object.keys(madeOn.docs), ...changes.map(({ path }) => path)])];
    const lost = replacedBy(shapesOf(paths, (path) => madeOn.docs[path]), shapesOf(paths, (path) => before.doc(path)), shapesOf(paths, (path) => after.doc(path)));
    return [...left, ...lost.flatMap((replaced) => {
      const theirs = lastAuthor(replaced, madeOn.tip, tip, send.slice(0, index), history);
      return theirs === "nobody" || (self !== undefined && theirs?.bySession === self) ? [] : wordsFor(replaced, { person: change.facts?.who, bySession: self }, theirs);
    })];
  });
}

const DOC = /^specs\/([^/]+)\/(?:spec|phases\/[^/]+)\.json$/;

export const shapesOf = (paths: readonly string[], docs: (path: string) => unknown): Shapes =>
  new Map(paths.flatMap((path) => { const shape = shapeOf(path, docs(path)); return shape ? [[path, shape] as const] : []; }));

function shapeOf(path: string, value: unknown): DocShape | undefined {
  const spec = DOC.exec(path)?.[1];
  if (spec === undefined || value === undefined) return undefined;
  if (path.endsWith("/spec.json")) return { spec, order: readSpecDoc(value).doc?.preferredOrder };
  const phase = readPhaseDoc(value).doc;
  return phase && { spec, phase: phaseShapes({ phases: [phase] })[0]! };
}

const sessionOf = ({ actor }: UnsentChange) => actor && crewId(actor.ref);

function wordsFor({ spec, phase, what, was }: Replaced, mine: Author, theirs: Author | undefined): Told[] {
  const about = { spec, ...(phase !== undefined && { phase }) }, where = phase === undefined ? spec : `phase ${phase} of ${spec}`;
  const value = was === undefined ? "none" : `"${was.length > MOST ? `${was.slice(0, MOST)}…` : was}"`;
  return [
    ...mine.bySession ? [{ to: mine.bySession, ...about, text: `Your change to ${what} in ${where} replaced ${theirs?.person ?? "somebody"}'s. Theirs was: ${value}` }] : [],
    ...theirs?.bySession ? [{ to: theirs.bySession, ...about, text: `${mine.person ?? "Somebody"}'s change to ${what} in ${where} replaced yours. Yours was: ${value}` }] : [],
  ];
}

// Who made that part what the change found. "nobody": it is as old as what the author knew, who had seen something newer that
// did not land. Undefined: nobody can tell any more.
function lastAuthor({ path, what }: Replaced, from: string, tip: string, earlier: readonly Sent[], history: () => Pick<RecordHistory, "versions">): Author | "nobody" | undefined {
  const landed = from === tip ? { ok: true as const, value: [] } : history().versions(path, from, tip);
  const versions = landed.ok && landed.value !== "replaced" ? landed.value : undefined;
  const parts = [...(versions ?? []).map(({ text, person, bySession }) => ({ by: { person, bySession }, doc: text === undefined ? undefined : parseDoc(text) })),
    ...earlier.filter(({ changes }) => changes.some((each) => each.path === path)).flatMap(({ change, before, changes }) => [
      { by: undefined, doc: before.doc(path) }, { by: { person: change.facts?.who, bySession: sessionOf(change) }, doc: viewWith(before, changes).doc(path) }])]
    .map(({ by, doc }) => ({ by, part: partOf(shapeOf(path, doc), what) }));
  return parts.findLast(({ by, part }, index) => by && index > 0 && part !== parts[index - 1]!.part)?.by ?? (versions && "nobody");
}
