export const SWEEP_LIMIT = 3;
const GIT_TEST = ".git.test.ts";

// Which real Git test files a `bun test` command line would run. `files` is every test file in the repo.
export function gitTestsSelected(args: readonly string[], files: readonly string[]): number {
  if (/--path-ignore-patterns[= ]\S*\.git\.test\.ts/.test(args.join(" "))) return 0;
  const words = args.slice(args.indexOf("test") + 1).filter(word => !word.startsWith("-"));
  const named = new Set(words.filter(word => word.endsWith(".test.ts")).map(word => word.replace(/^\.\//, "")));
  if (named.size) return [...named].filter(path => path.endsWith(GIT_TEST)).length;
  if (args.some(word => /^(-t|--test-name-pattern)(=|$)/.test(word))) return 0;
  const filters = words.filter(word => files.some(file => file.includes(word)));
  return files.filter(file => file.endsWith(GIT_TEST) && (!filters.length || filters.some(word => file.includes(word)))).length;
}

export function sweepRefusal(count: number): string | undefined {
  if (count <= SWEEP_LIMIT) return;
  return `Refused: this would run ${count} real Git test files, and a full sweep takes over an hour. `
    + `Run the ones your phase names, up to ${SWEEP_LIMIT} at a time, or \`bun run verify\` for the normal gate. `
    + "SPEC_GIT_SWEEP=1 allows a wide run for a full audit or when Anton asks.";
}
