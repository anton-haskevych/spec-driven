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
  // Files from before the hub know two apps and nothing else (crew/move/).
  const files = ["crew/**/*.ts", "commands/crew/**/*.ts"].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: tools, absolute: true })]).filter((file) => !relative(tools, file).startsWith("crew/move/"));
  expect(files.length).toBeGreaterThan(100);
  expect(files.flatMap((file) => guesses(readFileSync(file, "utf8")).map((guess) => `${relative(tools, file)}: ${guess}`))).toEqual([]);
});

test("each shape of a guess is seen, and what the compiler checks is let through", () => {
  for (const guess of ['worker.host === "claude" ? a : b', 'if (appOf(own) !== "codex") stop();', '"claude-cloud" == key', "deps.hosts[worker.host].stop(known)", "hosts[host]",
    'switch (host) { case "claude": return 1; default: return 2; }']) expect(guesses(guess), guess).toHaveLength(1);
  for (const fine of ['switch (key) { case "claude": return 1; case "codex": case "claude-cloud": return 2; }', "hosts[key]", "hosts.claude.listNow?.()", 'const host = "claude";', 'kind === "execute"'])
    expect(guesses(fine), fine).toEqual([]);
});
