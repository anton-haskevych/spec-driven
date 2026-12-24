import { expect, test } from "bun:test";
import { passedGates, questionIn } from "../crew/rules/cloud-question";
import { task } from "./record-factories";

test("the recommendation of a parked commit is taken out of its question", () => {
  expect(questionIn("Should a closed day show?\nRecommended: yes, greyed out,\nbecause people ask for it.")).toEqual({ question: "Should a closed day show?", recommend: "yes, greyed out,\nbecause people ask for it." });
  expect(questionIn("Which one?\n\nRecommended: the first.\n\nThe second costs more.")).toEqual({ question: "Which one?\n\nThe second costs more.", recommend: "the first." });
  expect(questionIn("Recommended: yes")).toEqual({ question: "Recommended: yes" });
  expect(questionIn("Which one?")).toEqual({ question: "Which one?" });
});

test("a gate is passed once everything before it is done, by an answer or by the project itself", () => {
  const tasks = [task({ id: "2.1", done: true }), task({ id: "2.2", text: "Gate: design" }), task({ id: "2.3" }), task({ id: "2.4", text: "Gate: goes out" })];
  const pass = (passesItself: boolean, approved: string[] = [], from = tasks) => { const { passed, waits } = passedGates(from, { passesItself, isApproved: (id) => approved.includes(id) }); return [passed.map((each) => [each.task.id, each.isApproved]), waits?.id]; };
  expect([pass(false), pass(false, ["2.2"]), pass(true)]).toEqual([[[], "2.2"], [[["2.2", true]], undefined], [[["2.2", false]], undefined]]);
  // Nobody is past the last one before 2.3 is done.
  expect(pass(false, ["2.2"], tasks.filter(({ id }) => id !== "2.3"))).toEqual([[["2.2", true]], "2.4"]);
});
