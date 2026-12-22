import { expect, test } from "bun:test";
import { completedFooter } from "./support/crew/crew-line";

const footer = "Crew: needs you 0 (in-flight.md) · say if wrong 1 · PR group ready no · next phase 2 · servers stopped none";

test("the completed phase footer must be unique, complete and terminal", () => {
  expect(completedFooter("Message\n" + footer + "\nHanded off.")).toBe(footer);
  expect(completedFooter(footer)).toBe(footer);
  for (const text of ["Crew:", footer + "\n" + footer, footer + "\nmore", footer.replace("needs you 0", "needs you 1"),
    footer.replace("phase 2", "same phase"), footer.replace("stopped none", "stopped "), footer.replace("1 ·", "-1 ·")]) {
    expect(completedFooter(text)).toBeUndefined();
  }
});
