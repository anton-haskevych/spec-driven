import type { CrewStore } from "../../crew/actions/worker-row";
import type { Crews, Worker } from "../../crew/rules/crews";

// The hub's tables as text. It knows the tables' own limits and nothing of the rules, so a rule that forgets one is found
// out here, as it would be by SQLite.
export function crewsInMemory(initial: Pick<Crews, "runs">): CrewStore {
  const throughText = (crews: Crews): Crews => JSON.parse(JSON.stringify(crews));
  let saved = throughText({ workers: [], claims: [], queue: { tail: 0, places: [] }, ...initial });
  return {
    read: () => saved,
    change(edit) {
      const changed = edit(saved);
      if (!changed.ok) return changed;
      const next = throughText(changed.value);
      const broken = brokenIndex(next);
      if (broken) throw Error(`the tables refuse this: ${broken}`);
      saved = next;
      return { ok: true, value: saved };
    },
  };
}

const LIVE = ["starting", "uncertain", "started"];

function brokenIndex({ workers, claims, runs }: Crews): string | undefined {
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
    workers: workers.map(({ id }) => id),
    claims: claims.map(({ project, spec, phase }) => [project, spec, phase].join("/")),
    runs: runs.map(({ id }) => id),
  };
  for (const [name, keys] of Object.entries(checks)) {
    const key = twice(keys);
    if (key !== undefined) return `${name} (${key})`;
  }
  return live.some(({ slot }) => slot !== undefined && (slot < 1 || slot > 6)) ? "slot out of range" : undefined;
}
