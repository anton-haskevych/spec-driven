import { describe, expect, test } from "bun:test";
import { findCrewLine } from "./support/crew/crew-line";

const CREW = "Crew: needs you 1 (in-flight.md) · say if wrong 3 · PR group ready B · next nothing · servers stopped none";

describe("findCrewLine", () => {
  test("reads the counts, the PR group and what's next from the last Crew: line", () => {
    expect(findCrewLine(`Done.\n${CREW}\nHanded off.`)).toEqual({ raw: CREW, needsYou: 1, sayIfWrong: 3, prGroupReady: "B", next: "nothing" });
  });

  test("PR group ready no is no group; next same phase is kept whole", () => {
    const line = findCrewLine("Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next same phase · servers stopped none");
    expect(line).not.toHaveProperty("prGroupReady");
    expect(line?.next).toBe("same phase");
  });

  test("no Crew: line is undefined", () => {
    expect(findCrewLine("Handed off.")).toBeUndefined();
  });
});
