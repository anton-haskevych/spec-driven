// What a tool puts into an ignored folder again by itself, by name. Only names that real projects have are here, and a name
// that isn't stays: more folders are kept then, and nothing is lost.

// "again": nobody keeps anything in there. "built": the output of a program, and people put files of their own beside it.
// "installed": packages, and somebody works on one of them in there.
export type Made = "again" | "built" | "installed" | "unknown";

const INSTALLED = "node_modules";
const BY_A_TOOL = /^(\.turbo|\.next|\.gradle|\.venv|\.(pytest|mypy|ruff)_cache|__pycache__|cdk\.out(\.standalone)?|\.DS_Store|next-env\.d\.ts|.+\.(log|tsbuildinfo|pyc))$/;

// People use most of these names too, so what makes them has to be beside them. `out` is not here: a real one held the
// databases and reports of a data move. Playwright empties its folders before each run.
const BESIDE_ITS_TOOL: readonly { name: RegExp; tool?: RegExp; made: Made }[] = [
  { name: /^logs$/, made: "built" },
  { name: /^(dist|build|coverage)$/, tool: /^(package\.json|pyproject\.toml|build\.gradle(\.kts)?)$/, made: "built" },
  { name: /^target$/, tool: /^(Cargo\.toml|pom\.xml)$/, made: "built" },
  { name: /^(test-results|playwright-report)$/, tool: /^playwright\.config\./, made: "again" },
  { name: /^worker-configuration\.d\.ts$/, tool: /^wrangler\./, made: "again" },
];

// `beside`: the names in the folder it lies in.
export function madeBy(name: string, beside: () => readonly string[]): Made {
  if (name === INSTALLED) return "installed";
  if (BY_A_TOOL.test(name)) return "again";
  const known = BESIDE_ITS_TOOL.find((each) => each.name.test(name)), tool = known?.tool;
  return known && (!tool || beside().some((other) => tool.test(other))) ? known.made : "unknown";
}

// What people write, export or keep. A build only copies such files, and then Git has them.
const SOMEBODYS = /^\.(git|env.*)$|\.(sqlite3?|db3?|sql|dump|bak|csv|tsv|xlsx?|ods|numbers|mdx?|txt|rtf|docx?|odt|pages|pdf|pem|key|p12|pfx|p8|jks|keystore)$/i;
// Bundlers collect these.
const LICENSES = /licen[sc]e|notices?\./i;

export const isSomebodys = (name: string): boolean => SOMEBODYS.test(name) && !LICENSES.test(name);
