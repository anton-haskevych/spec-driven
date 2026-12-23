import { expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import { eligiblePicks, firstPicks, type PickInputs } from "../crew/pick";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { joinedSpecState } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { phaseDoc, specDoc } from "./record-factories";

const pickRows = (input: PickInputs) => firstPicks(eligiblePicks(input), input.slots);

test("live picks advance calendar prerequisites within the original spec positions and keep hosting available", () => {
  const phases = [
    phaseDoc({ id: "1", pr: "H", due: "2026-01-01" }),
    phaseDoc({ id: "2", pr: "C" }),
    phaseDoc({ id: "3", pr: "C", needs: ["2"] }),
    phaseDoc({ id: "4", pr: "C", needs: ["3"] }),
  ];
  const ids = phases.map(p => p.id);
  const alpha = specFixture("alpha");
  const beta = specFixture("beta", { meta: { due: "2026-02-01" }, phases: [phaseState({ id: "1" })] });
  function ready(preferredOrder?: string[][]) {
    const spec = readSpecDoc({ ...specDoc({ name: "alpha", phases: ids }), preferredOrder }).doc!;
    alpha.state = joinedSpecState(alpha.node.spec, () => undefined, { spec, phases });
    const inputs = boardInputs([alpha, beta]);
    return buildBoard(inputs, NOW).lanes.ready;
  }
  expect(ready().map(r => r.spec + r.phase)).toEqual(["alpha1", "beta1", "alpha2"]);
  const rows = ready([["4"], ["1"]]);
  expect(rows.map(r => r.spec + r.phase)).toEqual(["alpha2", "beta1", "alpha1"]);
  const layout = specLayout(alpha.state, { cutFrom: "main", shipAlone: [] });
  const pick = (slots: number) => pickRows({ ready: rows.filter(r => r.spec === "alpha"), slots, me: "Editor",
    states: new Map([["alpha", alpha.state]]), layouts: new Map([["alpha", layout]]), busy: new Set(), awaited: [], unanswered: [] });
  expect(pick(1)).toEqual([{ spec: "alpha", phase: "2" }]);
  expect(pick(2).map(p => p.phase)).toEqual(["2", "1"]);
  expect(ready([["1","2"]])).toEqual(ready());
});

test("a long order keeps tied work eligible without creating dependency edges", () => {
  const ids = Array.from({ length: 20 }, (_, i) => String(i + 1));
  const groups = [ids.slice(15), ...ids.slice(0,15).reverse().map(id => [id])];
  const spec = readSpecDoc({ ...specDoc({ name: "alpha", phases: ids }), preferredOrder: groups }).doc!;
  const alpha = specFixture("alpha");
  alpha.state = joinedSpecState(alpha.node.spec, () => undefined, { spec, phases: ids.map(id => phaseDoc({ id })) });
  expect(buildBoard(boardInputs([alpha]), NOW).lanes.ready.map(row => row.phase)).toEqual(groups.flat());
});
