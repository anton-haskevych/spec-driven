import type { Result } from "../core/result";
import type { PickInputs } from "../crew/pick";
import type { ReservationRequest } from "../crew/reservations";
import type { RunFile } from "../crew/run-state";
import { specLayout } from "../pr/groups";
import { readyRow, specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";

interface FakeOffer { request: ReservationRequest; owner: string | null; hold: boolean }
interface FakeTickWorld extends Pick<PickInputs, "states" | "layouts" | "ready"> { run: RunFile }

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function run(overrides: Partial<RunFile> = {}): RunFile {
  return { state: "running", runner: "anton", launched: [], unanswered: [], caps: { workers: 3, babysitters: 1 }, ...overrides };
}

export function offer(spec: string, id = "1", kind: "execute" | "babysit" = "execute"): FakeOffer {
  return {
    owner: null, hold: kind === "babysit",
    request: {
      machine: "mac", user: "anton", source: { runtime: "codex", key: "home" },
      cwd: "/work/" + [spec, kind, id].join("-"), revision: "sha256:" + "a".repeat(64),
      target: { kind, spec, id },
    },
  };
}

export function world(...offers: FakeOffer[]): FakeTickWorld {
  const names = new Set(offers.map(o => o.request.target.spec));
  const states = new Map([...names].map(spec => [spec, specFixture(spec, {
    phases: [phaseState(), phaseState({ id: "2" })],
  }).state]));
  const layouts = new Map([...states].map(([spec, state]) => [spec, specLayout(state)]));
  const ready = offers.flatMap(({ request: { target } }) =>
    target.kind === "execute" ? [readyRow({ spec: target.spec, phase: target.id })] : []);
  return { run: run(), ready, states, layouts };
}

export function lanes(): FakeTickWorld {
  const ids = ["1a", "2", "3", "4"];
  const phases = ids.map((id, i) => phaseState({ id, edges: phaseEdges({
    pr: ["A", "A", "B", "C"][i], needs: id === "4" ? ["1a"] : [],
  }) }));
  const { state } = specFixture("alpha", { phases });
  const layout = specLayout(state, { cutFrom: "c0ffee", shipAlone: [] });
  return {
    ...world(...ids.map(id => offer("alpha", id)), offer("beta")),
    run: run({ spec: "alpha" }), states: new Map([["alpha", state]]), layouts: new Map([["alpha", layout]]),
  };
}

