import { expect } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { planCommand } from "../commands/plan";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { ChangesHere } from "../record/changes-here";
import { serializeDoc } from "../record/document";
import { joinDeps, phaseDeps } from "./command-deps";
import { docOf } from "./fake-record";
import { revisionFixture } from "./revision-fixture";
import type { Tree } from "./tree";

export const SESSION = "me";

interface Asked { also?: string[]; preferredOrder?: object[] }

// Nothing leaves before `sends`.
export function offlinePlan(tree: Tree, phases: PhaseDoc[]) {
  const fixture = revisionFixture(tree, phases), { record } = fixture;
  const seams = { ...fixture.seams, recordPorts: (...git: Parameters<NonNullable<typeof fixture.seams.recordPorts>>) => {
    const ports = fixture.seams.recordPorts!(...git)!;
    return { ...ports, changes: ports.changes && { ...ports.changes,
      save: (...asked: Parameters<ChangesHere["save"]>) => quiet(ports.changes!.save(...asked)), saveOnce: (...asked: Parameters<ChangesHere["saveOnce"]>) => quiet(ports.changes!.saveOnce(...asked)) } };
  } };
  const plan = (args: string[]) => planCommand(tree.root, args, joinDeps({ ...fixture, seams }));
  const version = (spec = "alpha") => (docOf(record, `specs/${spec}/spec.json`) as { planVersion: number }).planVersion;
  const scope = (also: string[] = []) => also.flatMap(name => ["--also", name]);
  // What a preview answers, also when it refuses.
  const asks = (changes: object[], { also, preferredOrder }: Asked = {}) =>
    plan(["revise", "alpha", "--file", tree.write("draft.json", JSON.stringify({ planVersion: version(), changes, preferredOrder })), ...scope(also)]);
  const preview = async (changes: object[], asked: Asked = {}) => {
    const shown = await asks(changes, asked);
    expect(shown).toStartWith("{");
    return { shown: JSON.parse(shown), apply: () => plan(["revise", "alpha", "--file", tree.write("preview.json", shown), ...scope(asked.also), "--apply"]) };
  };
  const phase = (...args: string[]) => phaseCommand(tree.root, args, phaseDeps({ ...fixture, seams, env: { CLAUDE_CODE_SESSION_ID: SESSION } }));
  const changes = fixture.seams.recordPorts!(undefined as never)!.changes!;
  const lands = (id: string, doc: object, spec = "alpha") => record.landFromAnotherMachine([{ path: `specs/${spec}/phases/${id}.json`, text: serializeDoc(doc) }]);
  return { ...fixture, show: () => plan(["show", "alpha"]), preview, asks, phase, lands, sends: () => changes.letLeave(() => true), changes, version };
}
const quiet = <T extends object>(saved: T) => ({ ...saved, send: undefined });
