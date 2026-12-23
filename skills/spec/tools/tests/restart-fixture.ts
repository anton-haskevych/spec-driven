import { join } from "node:path";
import { selectionWorld } from "../commands/crew/tick-ports";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { readReleased } from "../crew/launch-released";
import { newRunFile } from "../crew/run-state";
import { NOW } from "./board-factories";
import { OWN, tickPorts } from "./crew-tick-fast";
import { laneWorld } from "./lane-world";

// Ticks and launches are the real ones up to `claude --bg`.
export function restartCrew(options: Parameters<typeof laneWorld>[0] = { spec: "alpha" }) {
  const { spec } = options;
  const world = laneWorld(options);
  const { root, tree, deps, board, later } = world;
  tree.write(".git/spec-board/crew/run" + (spec ? "-" + spec : "") + ".md",
    newRunFile({ ...(spec && { spec }), runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  const words: Record<string, string> = {};
  const tick = (...flags: string[]) => {
    later();
    const { launch, ...ports } = tickPorts(selectionWorld(board(), NOW), []).fake;
    return crewTick(root, [...spec ? ["--spec", spec] : [], ...flags], deps, { ...ports, lastWords: async ({ id }) => words[id.split("-")[0]!] });
  };
  return {
    ...world, words, tick, common: join(root, ".git"),
    facts: () => readReleased(join(root, ".git")).flatMap(({ fact }) => fact ?? []),
    launch: (phase: string, ...notes: string[]) => crewLaunch(root, ["execute", "alpha", phase, ...notes.flatMap(note => ["--note", note])], deps),
    cleanup: () => tree.cleanup(),
  };
}
