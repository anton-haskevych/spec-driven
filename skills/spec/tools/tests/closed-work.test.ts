import { expect, test } from "bun:test";
import { closedWork } from "../crew/closed-work";
import type { Worker } from "../crew/rules/crews";

const left = (target: string, more: Partial<Worker> = {}): Worker => ({ id: crypto.randomUUID(), project: "crm", run: "r1", host: "claude", kind: "execute", spec: "tags", target,
  title: `tags execute ${target}`, madeAt: 0, state: "ended", leftAt: 1, closing: {}, ...more });
const stopped = (target: string) => left(target, { cwd: `/trees/${target}`, closing: { stoodDown: true } });

test("a crew goes on with what its workers left, and not with what a person stopped, took or runs now", () => {
  const { again, stoodDown } = closedWork({ ok: true, value: [
    left("1"), left("1", { state: "withdrawn", closing: undefined }),
    left("2"), stopped("2"),
    left("3"), left("3", { state: "started" }),
    left("4"), left("4", { run: undefined, state: "released" }),
    stopped("5"), left("5"),
    left("6", { kind: "babysit" }), left("7", { run: undefined }),
  ] }, []);
  expect(again.map(({ phase }) => phase)).toEqual(["1", "5"]);
  expect(["1", "2", "5"].map((phase) => stoodDown({ spec: "tags", phase })?.cwd)).toEqual([undefined, "/trees/2", undefined]);
});
