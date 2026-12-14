import { expect, test } from "bun:test";
import { resolveEdit, validRequest } from "../runtime/codex/board-invocation-target";
import { phaseDoc, specDoc, task } from "./record-factories";

const spec = "alpha";
const generation = crypto.randomUUID();
const head = "a".repeat(40);
const plan = {
  spec: specDoc({ name: spec, phases: ["1", "2"] }),
  phases: [
    phaseDoc({ title: "Checkout", tasks: [task({ text: "Keep both discounts" })] }),
    phaseDoc({ id: "2", title: "Receipts" }),
  ],
};

test("natural board requests cannot supply session evidence, approval or a target generation", () => {
  const request = { action: "join", spec };
  expect(validRequest(request)).toBeTrue();
  for (const key of ["expectedTip", "originKey", "generation", "own", "author", "proposedAt", "approved", "phase", "selectionId"]) {
    expect(validRequest({ ...request, [key]: head })).toBeFalse();
  }
  expect(validRequest({ action: "edit", spec, task: "Alpha", text: "A\nB" })).toBeFalse();
  expect(validRequest({ action: "join", spec: "../alpha" })).toBeFalse();
});

test("phase titles and task words resolve only one current record, preserving its identifiers", () => {
  const words = "Keep both discounts";
  const move = { action: "move", task: words, to: "Receipts", spec } as const;
  const edit = { action: "edit", task: words, text: "Ship both discounts", spec } as const;
  const rename = { action: "rename", phase: "Checkout", title: "Orders", spec } as const;
  const add = { action: "add", phase: "Checkout", text: "Track payment", spec } as const;
  const drop = { action: "drop", task: words, spec } as const;
  for (const change of [move, edit, rename, add, drop]) {
    expect(validRequest(change)).toBeTrue();
    expect(resolveEdit(change, plan, generation, head)).toMatchObject({ expectedTip: head, generation, action: "plan" });
  }
  expect(resolveEdit(move, plan, generation, head)).toMatchObject({ command: "move", intent: { tasks: ["1.1"], from: "1", to: "2" } });
  expect(resolveEdit(edit, plan, generation, head)).toMatchObject({ command: "task", intent: { action: "edit", task: "1.1" } });
  expect(resolveEdit(rename, plan, generation, head)).toMatchObject({ command: "set", intent: { phase: "1", fields: { title: "Orders" } } });
  expect(resolveEdit({ ...edit, task: "Keep" }, plan, generation, head)).toBeUndefined();
  const duplicate = structuredClone(plan);
  duplicate.phases[1]!.tasks[0]!.text = words;
  duplicate.phases[1]!.title = "Checkout";
  expect(resolveEdit(edit, duplicate, generation, head)).toBeUndefined();
  expect(resolveEdit(rename, duplicate, generation, head)).toBeUndefined();
});

test("one dependency changes without replacing local or cross-spec prerequisites", () => {
  const third = phaseDoc({ id: "3", title: "Delivery", needs: ["1", "other#2"], needsDeployed: ["1"], sameFilesAs: ["2"] });
  const joined = { spec: specDoc({ name: spec, phases: ["1", "2", "3"] }), phases: [...plan.phases, third] };
  const add = { action: "add-dependency", spec, phase: third.title, prerequisite: "Receipts" } as const;
  const remove = { ...add, action: "remove-dependency" } as const;
  const edit = (needs: string[]) => ({ action: "plan", command: "set", generation, expectedTip: head,
    intent: { spec, phase: third.id, fields: { needs } } } as const);
  expect(resolveEdit(add, joined, generation, head)).toEqual(edit(["1", "other#2", "2"]));
  expect(third.needs).toEqual(["1", "other#2"]);
  expect(resolveEdit(remove, joined, generation, head)).toBeUndefined();
  expect(resolveEdit({ ...remove, prerequisite: "Checkout" }, joined, generation, head)).toEqual(edit(["other#2"]));
  for (const prerequisite of ["Delivery", "Checkout", "Receip", "2", "other#2"]) {
    expect(resolveEdit({ ...add, prerequisite }, joined, generation, head)).toBeUndefined();
  }
  expect(validRequest({ ...add, fields: { needs: [] } })).toBeFalse();
  expect(validRequest({ ...remove, approved: true })).toBeFalse();
  const ambiguous = structuredClone(joined);
  ambiguous.phases[0]!.title = "Receipts";
  expect(resolveEdit(add, ambiguous, generation, head)).toBeUndefined();
  ambiguous.phases[0]!.title = "Delivery";
  expect(resolveEdit(add, ambiguous, generation, head)).toBeUndefined();
});

test("a phase scope accepts only one current task by exact text or stable ID inside that phase", () => {
  const text = "Check the total";
  const joined = { spec: plan.spec, phases: [
    phaseDoc({ id: "1", title: "Checkout", tasks: [task({ text })] }),
    phaseDoc({ id: "2", title: "Receipts", tasks: [task({ id: "1.7", text }), task({ id: "2.2", text: "Verify" })] }),
  ] };
  const edit = { spec, action: "edit", task: text, text: "Review totals" } as const;
  expect(resolveEdit(edit, joined, generation, head)).toBeUndefined();
  expect(resolveEdit({ ...edit, task: "1.7" }, joined, generation, head)).toBeUndefined();
  for (const from of ["2", "Receipts"]) {
    for (const selector of [text, "1.7"]) {
      const input = { ...edit, from, task: selector };
      expect(validRequest(input)).toBeTrue();
      expect(resolveEdit(input, joined, generation, head)).toMatchObject({ command: "task", expectedTip: head,
        intent: { action: "edit", phase: "2", task: "1.7", text: edit.text } });
      expect(resolveEdit({ spec, action: "drop", from, task: selector }, joined, generation, head))
        .toMatchObject({ command: "task", intent: { action: "drop", phase: "2", task: "1.7" } });
      expect(resolveEdit({ spec, action: "move", from, task: selector, to: "1" }, joined, generation, head))
        .toMatchObject({ command: "move", intent: { from: "2", to: "1", tasks: ["1.7"] } });
    }
  }
  for (const selector of ["1.7", "Verify", "Check", "#1"]) {
    expect(resolveEdit({ ...edit, from: "1", task: selector }, joined, generation, head)).toBeUndefined();
  }
  expect(resolveEdit({ ...edit, from: "Unknown" }, joined, generation, head)).toBeUndefined();
  expect(resolveEdit({ action: "move", spec, task: text, from: "2", to: "Receipts" }, joined, generation, head)).toBeUndefined();
  for (const from of [null, "", " 2 ", "1\n2", 2, undefined]) expect(validRequest({ ...edit, from })).toBeFalse();
  const ambiguous = structuredClone(joined);
  ambiguous.phases[0]!.title = "2";
  expect(resolveEdit({ ...edit, from: "2" }, ambiguous, generation, head)).toBeUndefined();
  const source = ambiguous.phases[1]!;
  source.tasks.push(task({ id: "2.3", text }));
  expect(resolveEdit({ ...edit, from: "Receipts" }, ambiguous, generation, head)).toBeUndefined();
  source.tasks[2]!.text = "1.7";
  expect(resolveEdit({ ...edit, from: "Receipts", task: "1.7" }, ambiguous, generation, head)).toBeUndefined();
  source.tasks[2]!.text = "1.1";
  expect(resolveEdit({ ...edit, from: "Receipts", task: "1.1" }, ambiguous, generation, head)).toBeUndefined();
});
