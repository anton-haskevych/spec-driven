import type { RunResult } from "../core/run";

// Commits that are only their parents, and what Git answers about them. The newest parent comes first. `refs` are names of
// commits, and `files` what each commit changed. Git says of a clone that is cut off somewhere that it is shallow.
export function fakeHistory(parents: Map<string, readonly string[]>, refs = new Map<string, string>(), files = new Map<string, readonly string[]>()) {
  const clone = { isShallow: false };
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
  const inZ = (paths: readonly string[]) => said(paths.map((path) => `${path}\0`).join(""));
  const commitOf = (name: string): string | undefined => {
    const [, of, parent] = /^(.*?)(\^1)?$/.exec(name.replace("^{commit}", ""))!, sha = refs.get(of!) ?? of!;
    return parent ? parents.get(sha)?.[0] : parents.has(sha) ? sha : undefined;
  };
  const lacks = (names: readonly string[]): RunResult | undefined => names.every(commitOf) ? undefined : { code: 128, stdout: "", stderr: "fatal: bad object" };
  return {
    parents, refs, reach, files, clone,
    // Undefined: it is no question about history.
    answer(argv: readonly string[]): RunResult | undefined {
      if (argv.includes("--is-shallow-repository")) return said(`${clone.isShallow}\n`);
      if (argv.includes("cat-file")) return lacks([argv.at(-1)!]) ?? said("");
      if (argv.includes("diff")) return lacks(argv.slice(-3, -1)) ?? inZ(files.get(commitOf(argv.at(-2)!)!) ?? []);
      if (argv.includes("log") && argv.includes("--name-only")) {
        const end = argv.indexOf("--not"), [sha, ...excluded] = [argv[end - 1]!, ...argv.slice(end + 1)];
        const known = reach(excluded.map((name) => commitOf(name)!));
        return lacks([sha, ...excluded]) ?? inZ([...reach([commitOf(sha)!])].filter((each) => !known.has(each) && parents.get(each)!.length < 2).flatMap((each) => files.get(each) ?? []));
      }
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
