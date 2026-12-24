// What a tool puts into an ignored folder again by itself, by name. Only names that real projects have are here, and a name
// that isn't stays: more folders are kept then, and nothing is lost.

// "again": nobody keeps anything in there. "built": the output of a build, and people put a database beside it.
export type Made = "again" | "built" | "unknown";

const BY_A_TOOL = /^(node_modules|\.turbo|\.next|\.gradle|\.venv|\.(pytest|mypy|ruff)_cache|__pycache__|cdk\.out(\..+)?|\.DS_Store|next-env\.d\.ts|turbo-.+\.log|.+\.(tsbuildinfo|pyc))$/;

// People use these names too, so what makes them has to be beside them. `out` and `logs` are not here: real ones held the
// databases and reports of a data move.
const BESIDE_ITS_TOOL: readonly { name: RegExp; tool: RegExp; made: Made }[] = [
  { name: /^(dist|build|coverage)$/, tool: /^(package\.json|pyproject\.toml|build\.gradle(\.kts)?)$/, made: "built" },
  { name: /^target$/, tool: /^(Cargo\.toml|pom\.xml)$/, made: "built" },
  { name: /^(test-results|playwright-report)$/, tool: /^playwright\.config\./, made: "built" },
  { name: /^worker-configuration\.d\.ts$/, tool: /^wrangler\./, made: "again" },
];

// `beside`: the names in the folder it lies in.
export function madeBy(name: string, beside: () => readonly string[]): Made {
  if (BY_A_TOOL.test(name)) return "again";
  const known = BESIDE_ITS_TOOL.find((each) => each.name.test(name));
  return known && beside().some((other) => known.tool.test(other)) ? known.made : "unknown";
}

// What no build makes. In its output it is somebody's.
export const isSomebodys = (name: string): boolean => /^\.(git|env.*)$|\.(sqlite3?|db3?)$/i.test(name);
