import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { TRAITS } from "../crew/host-traits";

// A worker runs in one of three places, and a fourth may come. What decides by place in the crew has to stop compiling then,
// so it is a record over HostKey, a question to the host, or a switch without a default. These three shapes compile with a
// new place and take it for one of the old ones.

const tools = join(import.meta.dir, "..");
const PLACES = Object.keys(TRAITS);
const isPlace = (node: SgNode | null | undefined) => node?.kind() === "string" && PLACES.includes(node.text().slice(1, -1));

function guesses(source: string): string[] {
  if (!source.includes("hosts") && !PLACES.some(place => source.includes(place))) return [];
  const root = parse(Lang.TypeScript, source).root();
  const compared = root.findAll({ rule: { kind: "binary_expression" } })
    .filter((node) => /^[!=]==?$/.test(node.field("operator")?.text() ?? "") && (isPlace(node.field("left")) || isPlace(node.field("right"))));
  const defaulted = root.findAll({ rule: { kind: "switch_body" } })
    .filter((node) => node.children().some((each) => each.kind() === "switch_case" && isPlace(each.field("value"))) && node.children().some((each) => each.kind() === "switch_default"));
  const picked = root.findAll({ rule: { kind: "subscript_expression" } })
    .filter((node) => /(^|\.)hosts$/.test(node.field("object")?.text() ?? "") && /(^|\.)host$/.test(node.field("index")?.text() ?? ""));
  return [...compared, ...defaulted, ...picked].map((node) => node.text());
}

test("nothing in the crew guesses where a worker runs", () => {
  // Remove with the two-host file migration. Repeated comparisons count separately.
  const files = ["crew/**/*.ts", "commands/crew/**/*.ts"].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: tools, absolute: true })]);
  expect(files.length).toBeGreaterThan(100);
  const found = files.flatMap(file => guesses(readFileSync(file, "utf8")).map(guess => relative(tools, file) + ": " + guess));
  expect(found.sort()).toEqual([
    'crew/move/old-crews.ts: worker.host === "claude"',
    'crew/move/old-reservations.ts: runtime !== "claude"',
    'crew/move/old-reservations.ts: runtime !== "codex"',
    'crew/move/old-reservations.ts: work.host === "claude"',
    'crew/move/old-reservations.ts: work.host === "codex"',
    'crew/move/settle.ts: worker.host === "codex"',
  ]);
});

test("each shape of a guess is seen, and what the compiler checks is let through", () => {
  for (const guess of ['worker.host === "claude" ? a : b', 'if (appOf(own) !== "codex") stop();', '"claude-cloud" == key', "deps.hosts[worker.host].stop(known)", "hosts[host]",
    'switch (host) { case "claude": return 1; default: return 2; }']) expect(guesses(guess), guess).toHaveLength(1);
  for (const fine of ['switch (key) { case "claude": return 1; case "codex": case "claude-cloud": return 2; }', "hosts[key]", "hosts.claude.listNow?.()", 'const host = "claude";', 'kind === "execute"'])
    expect(guesses(fine), fine).toEqual([]);
});
