import { expect, test } from "bun:test";
import { selectionWorld } from "../commands/crew/tick-ports";
import { planSourceOf } from "../plan/read-plans";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { crewChoices } from "./crew-choices";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";

function offers(shared: boolean) {
  const docs = (name: string) => joinedDocs(name, ["A", "B", "C"].map((pr, i) => phaseDoc({
    id: String(i + 1), pr, ...(name === "beta" && i === 2 && { needsMerged: ["alpha#1"] }),
  })), { status: "active" });
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf({ ...docs("alpha"), ...docs("beta") }) });
  const fixtures = ["alpha", "beta"].map(name => {
    const { phases } = plans.state({ name, dir: "/specs/" + name });
    return specFixture(name, { phases, codeMapPaths: shared ? ["src/one.ts"] : [] });
  });
  const world = selectionWorld(boardInputs(fixtures, { plans }), NOW);
  return crewChoices(world, { slots: 5 });
}

test("board selection keeps three plus two group checkouts and holds the consumer", () => {
  const { starts, text } = offers(false);
  expect(starts.sort(), text).toEqual(["alpha 1", "alpha 2", "alpha 3", "beta 1", "beta 2"]);
});

test("the first admitted spec holds overlapping work even during the same selection", () => {
  const { starts, text } = offers(true);
  expect(starts.length, text).toBeGreaterThan(0);
  expect(new Set(starts.map(title => title.split(" ")[0])).size).toBe(1);
});
