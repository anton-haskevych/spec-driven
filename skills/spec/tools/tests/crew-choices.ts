import { selectWork } from "../commands/crew/tick-selection";
import type { TickWorld } from "../commands/crew/tick-world";
import { closedWork } from "../crew/closed-work";
import { boardScope, type CrewTerms } from "../crew/scope";
import { fastCrewDeps } from "./crew-fake-deps";

type Given = Partial<Omit<Parameters<typeof selectWork>[0], "world" | "run">> & { spec?: string; run?: Partial<CrewTerms>; root?: string };

// What a crew would start from this board and why the rest waits. Nothing starts. Without a spec it is the crew of the whole board.
export function crewChoices(board: Partial<TickWorld>, { root = "/crm", spec, run, ...given }: Given = {}) {
  const world: TickWorld = { sessions: { ok: true, value: [] }, claims: [], ready: [], states: new Map(), layouts: new Map(), ...board };
  const { picks, questions, reasons, notices, edits } = selectWork({
    world, run: { ...(spec && { spec }), runner: "anton", state: "running", unanswered: [], ...run }, unread: [], projectDir: root, deps: fastCrewDeps(root),
    scope: spec ? { spec } : boardScope([], world.layouts), paused: false, holds: [], awaited: [], slots: 3, closed: closedWork({ ok: true, value: [] }, []), ...given,
  });
  return { starts: picks.map(({ spec: on, phase }) => `${on} ${phase}`), questions, notices, edits, text: [...notices, ...reasons].join("\n") };
}
