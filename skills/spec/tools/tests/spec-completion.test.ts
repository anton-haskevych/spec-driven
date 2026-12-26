import { expect, test } from "bun:test";
import { isFinished, markRequiredChecks, nodesFromSpecs } from "../graph/nodes";
import { planSourceOf } from "../plan/read-plans";
import { readySet } from "../ready/ready-set";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { specFiles, type PhaseSpec } from "./join-fixtures";

function files(name: string, phases: PhaseSpec[] = []) {
  const text = specFiles(phases);
  return { name, path: name, read: (path: string) => text.get(path), has: (path: string) => text.has(path) };
}

const supplier = files("supplier", [
  { id: "1", edges: "work: code", done: true, tasks: [["Built", true]] },
  { id: "2", edges: "work: ask\nneeds: []", tasks: ["Notify"] },
  { id: "3", edges: "work: check\nneeds: []", tasks: ["Count"] },
]);
const nodesFor = (docs = {}) => nodesFromSpecs([supplier, files("shop")], planSourceOf({ kind: "read", live: true, view: viewOf(docs) }));

test("whole file waits ignore asks and unused checks, named waits still require them", () => {
  const nodes = nodesFor();
  const phases = ["supplier", "supplier#2", "supplier#3"].map((ref, i) =>
    phaseState({ id: String(i), edges: phaseEdges({ declared: true, needs: [ref] }) }));
  expect(readySet({ spec: files("other"), hasProgress: true, phases }, nodes).ready.map(p => p.id)).toEqual(["0"]);
  expect(isFinished(nodes.get("supplier")!)).toBeTrue();
});

test("an open joined range consumer keeps a file check required until it finishes", () => {
  const supplierDone = (done: boolean) => {
    const consumer = phaseDoc({ needs: ["supplier#2-3"], tasks: [task({ done })] });
    return isFinished(nodesFor(joinedDocs("shop", [consumer])).get("supplier")!);
  };
  expect(supplierDone(false)).toBeFalse();
  expect(supplierDone(true)).toBeTrue();
});

test("unreadable joined phases cannot disappear behind an optional ask", () => {
  const docs = joinedDocs("supplier", [phaseDoc({ code: false, work: "ask" })], { phases: ["1", "2"] });
  const nodes = nodesFor(docs);
  expect(isFinished(nodes.get("supplier")!)).toBeFalse();
  const phase = phaseState({ edges: phaseEdges({ declared: true, needs: ["supplier"] }) });
  expect(readySet({ spec: files("other"), hasProgress: true, phases: [phase] }, nodes).ready).toBeEmpty();
});

test("a preview that removes the last consumer releases its check without altering the current graph", () => {
  const nodes = nodesFor(joinedDocs("shop", [phaseDoc({ needs: ["supplier#3"] })]));
  const preview = new Map(nodes);
  preview.set("shop", { ...nodes.get("shop")!, phases: [] });
  markRequiredChecks(preview);
  expect(isFinished(preview.get("supplier")!)).toBeTrue();
  expect(isFinished(nodes.get("supplier")!)).toBeFalse();
});
