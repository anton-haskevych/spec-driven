import { join } from "node:path";
import { watchDirectories } from "../../crew/wait-signals";

export function jobSignals(home: string, ids: readonly string[], wake: () => void) {
  const jobs = join(home, "jobs");
  const names = ids.filter(id => /^[0-9a-f]{8}$/.test(id));
  const closeRoot = watchDirectories([jobs], name => !name || names.includes(name), wake);
  const closeJobs = watchDirectories(names.map(id => join(jobs, id)), name => !name || name === "state.json", wake);
  return () => { closeRoot(); closeJobs(); };
}
