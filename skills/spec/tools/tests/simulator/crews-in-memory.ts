import type { CrewStore } from "../../crew/actions/worker-row";
import type { ClaimRow } from "../../claims/claim-row";
import type { Crews, CrewRun, Worker } from "../../crew/rules/crews";

// The hub's tables as text. It knows the tables' own limits and nothing of the rules, so a rule that forgets one is found
// out here, as it would be by SQLite.
export function crewsInMemory(initial: { runs: readonly CrewRun[]; workers?: readonly Worker[] }, claims: () => readonly ClaimRow[]): CrewStore {
  const throughText = ({ claims: _, ...crews }: Crews): Omit<Crews, "claims"> => JSON.parse(JSON.stringify(crews));
  let saved = throughText({ workers: [], claims: [], queue: { places: [] }, rotations: [], ...initial });
  const read = () => ({ ...saved, claims: claims() });
  return {
    read,
    change(edit) {
      const before = read();
      const changed = edit(before);
      if (!changed.ok) return changed;
      if (changed.value.claims !== before.claims) throw Error("the crews' store doesn't save claims");
      const next = throughText(changed.value);
      const broken = brokenIndex(next);
      if (broken) throw Error(`the tables refuse this: ${broken}`);
      saved = next;
      return { ok: true, value: read() };
    },
  };
}

const LIVE = ["starting", "uncertain", "started"];

function brokenIndex({ workers, runs, rotations }: Omit<Crews, "claims">): string | undefined {
  const live = workers.filter(({ state }) => LIVE.includes(state));
  const twice = (keys: readonly (string | number | undefined)[]) => {
    const given = keys.filter((key) => key !== undefined);
    return given.find((key, at) => given.indexOf(key) !== at);
  };
  const target = ({ project, spec, kind, target }: Worker) => [project, spec, kind, target].join("/");
  const checks = {
    one_worker_per_target: live.map(target),
    one_worker_per_folder: live.map(({ cwd }) => cwd),
    one_worker_per_slot: live.map(({ slot }) => slot),
    one_open_rotation: rotations.filter(({ stage }) => stage === "starting" || stage === "started").map(({ run }) => run),
    workers: workers.map(({ id }) => id),
    runs: runs.map(({ id }) => id),
    one_open_run: runs.filter(({ state }) => state !== "finished").map(({ commonDir, spec }) => [commonDir, spec].join("/")),
  };
  for (const [name, keys] of Object.entries(checks)) {
    const key = twice(keys);
    if (key !== undefined) return `${name} (${key})`;
  }
  return live.some(({ slot }) => slot !== undefined && (slot < 1 || slot > 6)) ? "slot out of range" : undefined;
}
