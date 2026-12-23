import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newRunFile, withLaunched } from "../crew/run-state";

export function mixedHistory(cwd: string, home: string) {
  const root = join(cwd, ".git/spec-board");
  const run = newRunFile({ spec: "old", runner: "tester", overseer: "prior", started: "then", caps: { workers: 1, babysitters: 1 } });
  const claim = { spec: "pr-babysit", phase: "8", workspace: cwd, sessionId: "previous", claimedAt: "2026-10-07T00:00:00Z" };
  const entries = Array.from({ length: 38 }, (_, i) => ({
    id: (i + 1).toString(16).padStart(8, "0"), title: "old execute " + (i + 1), at: "then",
  }));
  const jobs = join(home, ".claude/jobs");
  mkdirSync(join(jobs, "00000000/tmp"), { recursive: true });
  mkdirSync(join(home, ".claude/sessions"), { recursive: true });
  const preserved: Array<readonly [string, string]> = [];
  function save(dir: string, name: string, bytes: string) {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, name);
    writeFileSync(path, bytes);
    preserved.push([path, bytes]);
  }
  for (const [i, state] of ["done", "done", "done", "stopped", "stopped", "blocked", "failed", "working"].entries()) {
    const { id, title } = i < 7 ? entries[i]! : { id: "aaaa0000", title: "outside execute 4" };
    save(join(jobs, id), "state.json", JSON.stringify({
      sessionId: id + "-1234-4567-8912-123456789abc", name: title, cwd: "/removed/" + id, state,
    }));
  }
  save(join(root, "crew/pages"), "old.html", "saved");
  save(join(root, "crew"), "boot.md", "prior boot");
  // Nobody oversees this run or is behind this claim any more, so a tick closes the workers that ended and frees the
  // claim. Everything else is history and stays.
  save(join(root, "crew"), "run-old.md", withLaunched(run, entries));
  preserved.pop();
  save(join(root, "claims"), "pr-babysit#8.json", JSON.stringify(claim));
  const [deadClaim] = preserved.pop()!;
  return { preserved, deadClaim, endedJobs: entries.slice(0, 7).filter((_, i) => i !== 5).map(({ id }) => id) };
}
