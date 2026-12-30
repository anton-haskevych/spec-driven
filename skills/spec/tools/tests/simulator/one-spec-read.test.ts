import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { neighborhoodReport } from "../../commands/graph";
import { committedDocs, type AnySpec } from "../../core/spec-docs";
import { WORK_KINDS } from "../../core/work-kind";
import { phaseEdgeIssues } from "../../doctor/phase-edges";
import { taskPhaseIssues } from "../../doctor/task-phases";
import { graphIssues } from "../../graph/checks";
import { specsAround, type SpecNodes } from "../../graph/around";
import { nodesFromSpecs } from "../../graph/nodes";
import { textsInHub, textsInMemory } from "../../mainline/doc-texts";
import { specIndex } from "../../mainline/spec-index";
import { refsToPhase } from "../../phases/review-refs";
import { planSourceOf, type PlanSource } from "../../plan/read-plans";
import { projectWaits } from "../../plan/wait-graph";
import { specLayout } from "../../pr/groups";
import { deliveryFinding } from "../../ready/delivery";
import { neighborsOf } from "../../ready/neighbors";
import { readySet } from "../../ready/ready-set";
import { changedWaits } from "../../ready/work-waits";
import { viewOf } from "../fake-record";
import { joinedDocs, phaseDoc, task } from "../record-factories";
import { holdsInEveryOrder } from "./random-orders";

// One name is part of another, and one is also a word people write.
const NAMES = ["pay", "pay-now", "code", "d", "e", "f", "g"];
const PATHS = ["src/a.ts", "src/b.ts", "src/c.ts"];
const RELATIONS = ["needs", "part-of", "supersedes", "related"] as const;
const EDGES = [["needs", "needs"], ["needs-merged", "needsMerged"], ["needs-deployed", "needsDeployed"], ["same-files-as", "sameFilesAs"]] as const;

interface Made {
  status: string; board: boolean; paths: string[];
  relations: { type: (typeof RELATIONS)[number]; ref: string }[];
  phases: { work: (typeof WORK_KINDS)[number]; done: boolean; edges: { kind: number; ref: string }[] }[];
}

const ref = fc.tuple(fc.constantFrom(...NAMES), fc.constantFrom("", "#1", "#2")).map(parts => parts.join(""));
const made: fc.Arbitrary<Made> = fc.record({
  status: fc.constantFrom("active", "active", "draft", "done", "abandoned"), board: fc.boolean(), paths: fc.subarray(PATHS, { maxLength: 2 }),
  relations: fc.array(fc.record({ type: fc.constantFrom(...RELATIONS), ref }), { maxLength: 2 }),
  phases: fc.array(fc.record({ work: fc.constantFrom(...WORK_KINDS), done: fc.boolean(), edges: fc.array(fc.record({ kind: fc.nat(3), ref }), { maxLength: 2 }) }), { minLength: 1, maxLength: 2 }),
});

function documentsOf(specs: readonly (readonly [string, Made])[]): { files: Map<string, string>; plans: PlanSource } {
  const files = new Map<string, string>(), board: Record<string, unknown> = {};
  for (const [name, { status, relations, phases, paths, board: joined }] of specs) {
    const put = (file: string, lines: string[]) => files.set(`docs/specs/${name}/${file}`, lines.join("\n"));
    const parent = relations.find(({ type }) => type === "part-of");
    const lists = RELATIONS.filter(type => type !== "part-of").map(type => `${type}: [${relations.filter(each => each.type === type).map(each => JSON.stringify(each.ref)).join(", ")}]`);
    put("CLAUDE.md", ["---", `status: ${status}`, ...(parent ? [`part-of: "${parent.ref}"`] : []), ...lists, "---", `# ${name}`]);
    put("code-map.md", paths.map(path => `| \`${path}\` | role |`));
    if (joined) {
      Object.assign(board, joinedDocs(name, phases.map(({ work, done, edges }, at) => phaseDoc({
        id: String(at + 1), work, code: work === "code", tasks: [task({ id: `${at + 1}.1`, done })],
        ...Object.fromEntries(EDGES.map(([, key], kind) => [key, edges.filter(edge => edge.kind === kind).map(edge => edge.ref)])),
      })), { status, layout: 4 }));
      put("progress.md", ["> On the board since 2026-12-29. This list is frozen; the board is the source."]);
      continue;
    }
    put("progress.md", phases.map(({ done }, at) => `- [${done ? "x" : " "}] Phase ${at + 1} — P → \`phases/phase-${at + 1}.md\``));
    phases.forEach(({ work, edges }, at) => put(`phases/phase-${at + 1}.md`, ["---", `work: ${work}`,
      ...EDGES.map(([key], kind) => `${key}: [${edges.filter(edge => edge.kind === kind).map(edge => JSON.stringify(edge.ref)).join(", ")}]`), "---", "## Deliverables", "- [ ] Do it"]));
  }
  return { files, plans: planSourceOf({ kind: "read", live: true, view: viewOf(board) }) };
}

// Everything a command says about one spec that depends on others.
function answersAbout(name: string, nodes: SpecNodes, plans: PlanSource) {
  const { spec } = nodes.get(name)!;
  const state = plans.state(spec), waits = projectWaits(nodes, plans.state);
  const onDisk = { ...state, spec: { name, dir: "/" } };
  const none = new Map([[name, state.phases.map(({ id }) => ({ id, code: true, needs: [] }))]]);
  return {
    links: neighborhoodReport(nodes, name, "/").split("\n").toSorted(),
    ready: readySet(state, nodes),
    incoming: [undefined, ...state.phases.map(({ id }) => id)].map(id => refsToPhase(state, id, nodes, plans.state).toSorted()),
    release: deliveryFinding(state, nodes, specLayout(state), plans.joined(name), neighborsOf(nodes, plans.state)),
    doctor: [...graphIssues(nodes, name, "CLAUDE.md"), ...phaseEdgeIssues(onDisk, nodes), ...taskPhaseIssues(onDisk, undefined, waits)].map(({ problem }) => problem).toSorted(),
    changed: changedWaits(waits, none).toSorted(),
    required: nodes.get(name)!.phases,
  };
}

function hubWith(files: ReadonlyMap<string, string>): Database {
  const db = new Database(":memory:");
  db.run("CREATE TABLE main_documents (project TEXT, path TEXT, body TEXT, PRIMARY KEY (project, path))");
  const put = db.query("INSERT INTO main_documents VALUES ('p', ?, ?)");
  db.transaction(() => { for (const [path, text] of files) put.run("sub/" + path, text); })();
  return db;
}

test("an answer about one spec is the same from its links as from all specs, in the hub and in memory", async () => {
  await holdsInEveryOrder(fc.tuple(...NAMES.map(name => fc.tuple(fc.constant(name), made))), specs => {
    const { files, plans } = documentsOf(specs);
    const all = nodesFromSpecs<AnySpec>(committedDocs("c", files).specs(), plans);
    using db = hubWith(files);
    for (const texts of [textsInMemory(files), textsInHub(db, "p", "sub/")]) {
      const index = specIndex(texts, plans, [], () => undefined);
      for (const name of NAMES.slice(0, 3))
        expect(answersAbout(name, specsAround([name], index, plans), plans)).toEqual(answersAbout(name, all, plans));
    }
  }, 40);
});

const quiet: Made = { status: "active", board: false, paths: [], relations: [], phases: [{ work: "code", done: false, edges: [] }] };
const waitsFor = (ref: string): Made => ({ ...quiet, phases: [{ work: "code", done: false, edges: [{ kind: 0, ref }] }] });

// "e" is linked to "pay" only through the check that it waits for, and without it "d" would count as finished.
test("a check that a third spec waits for keeps its spec open", () => {
  const check: Made = { ...quiet, phases: [{ work: "check", done: false, edges: [] }] };
  const { files, plans } = documentsOf([["pay", { ...quiet, relations: [{ type: "needs", ref: "d" }] }], ["d", check], ["e", waitsFor("d#1")]]);
  const nodes = specsAround(["pay"], specIndex(textsInMemory(files), plans, [], () => undefined), plans);
  expect(neighborhoodReport(nodes, "pay", "/")).toContain("- needs: d  NOT DONE (blocks)");
});

// Its only phase is a check, so without "pay" it would count as finished and share files with nobody.
test("a spec kept open by a check that another waits for still shares its files", () => {
  const check: Made = { ...quiet, paths: ["src/a.ts"], phases: [{ work: "check", done: false, edges: [] }] };
  const { files, plans } = documentsOf([["pay", waitsFor("d#1")], ["d", check], ["g", { ...quiet, paths: ["src/a.ts"] }]]);
  const nodes = specsAround(["d"], specIndex(textsInMemory(files), plans, [], () => undefined), plans);
  expect(neighborhoodReport(nodes, "d", "/")).toContain("- overlap?: g shares src/a.ts and no relation is declared");
});

test("one spec opens the same documents among a thousand specs as among ten", () => {
  const openedAmong = (count: number) => {
    const others = Array.from({ length: count - 4 }, (_, at): [string, Made] => ["other-" + at, { ...waitsFor(`other-${at + 1}`), board: at % 2 === 0, paths: ["src/other.ts"] }]);
    const { files, plans } = documentsOf([["pay", { ...waitsFor("d#1"), paths: ["src/a.ts"] }], ["d", quiet], ["e", { ...waitsFor("pay"), board: true }], ["f", { ...quiet, paths: ["src/a.ts"] }], ...others]);
    using db = hubWith(files);
    const texts = textsInHub(db, "p", "sub/"), opened: string[] = [];
    const counted = { ...texts,
      read(paths: readonly string[]) { opened.push(...paths); return texts.read(paths); },
      holding(...asked: Parameters<typeof texts.holding>) { const found = texts.holding(...asked); opened.push(...found.keys()); return found; } };
    const nodes = specsAround(["pay"], specIndex(counted, plans, [], () => undefined), plans);
    expect([...nodes.keys()].toSorted()).toEqual(["d", "e", "f", "pay"]);
    return opened.toSorted();
  };
  expect(openedAmong(1000)).toEqual(openedAmong(10));
});
