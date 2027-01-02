import type { RunResult } from "../core/run";

// Commits that are only their parents, and what Git answers about them. The newest parent comes first. `refs` are names of
// commits.
export function fakeHistory(parents: Map<string, readonly string[]>, refs = new Map<string, string>()) {
  const reach = (commits: readonly string[]) => {
    const seen = new Set<string>(), left = [...commits];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      left.push(...parents.get(next) ?? []);
    }
    return seen;
  };
  // The first one that both have, from the nearest on.
  const mergeBase = (a: string, b: string) => {
    const own = reach([a]);
    for (let level = [b]; level.length; level = level.flatMap((commit) => parents.get(commit) ?? [])) {
      const shared = level.find((commit) => own.has(commit));
      if (shared) return shared;
    }
    return undefined;
  };
  const isAncestor = (a: string, b: string): RunResult => {
    const missing = [a, b].find((commit) => !parents.has(commit));
    if (missing !== undefined) return { code: 128, stdout: "", stderr: `fatal: Not a valid commit name ${missing}` };
    return { code: reach([b]).has(a) ? 0 : 1, stdout: "", stderr: "" };
  };
  const said = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });
  return {
    parents, refs, reach,
    // Undefined: it is no question about history.
    answer(argv: readonly string[]): RunResult | undefined {
      if (argv.includes("merge-base")) {
        const [a, b] = argv.slice(-2).map((name) => refs.get(name) ?? name) as [string, string];
        if (argv.includes("--is-ancestor")) return isAncestor(a, b);
        const base = mergeBase(a, b);
        return base === undefined ? { code: 1, stdout: "", stderr: "" } : said(`${base}\n`);
      }
      if (!argv.includes("rev-list") || !argv.includes("--parents")) return undefined;
      const wanted: string[] = [], left: string[] = [];
      for (const word of argv.slice(argv.indexOf("--parents") + 1)) {
        const [a, b] = word.split("...") as [string, string?];
        wanted.push(a, ...b === undefined ? [] : [b]);
        if (b !== undefined) left.push(mergeBase(a, b)!);
      }
      const known = reach(left), listed: string[] = [], done = new Set<string>(known);
      const visit = (commit: string) => {
        if (done.has(commit)) return;
        done.add(commit);
        for (const parent of parents.get(commit) ?? []) visit(parent);
        listed.push([commit, ...parents.get(commit) ?? []].join(" "));
      };
      wanted.forEach(visit);
      return said(listed.reverse().map((line) => `${line}\n`).join(""));
    },
  };
}
