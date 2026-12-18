import { expect, test } from "bun:test";
import { MACHINE_WORKERS, machineFree } from "../crew/machine";

test("the limit is 6, and what is free never goes below zero", () => {
  expect(MACHINE_WORKERS).toBe(6);
  expect([machineFree(2), machineFree(6), machineFree(9)]).toEqual([4, 0, 0]);
});
