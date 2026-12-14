import { expect, test } from "bun:test";
import { numberedOrientation } from "../runtime/claude/numbered-orientation";

test("bare execution text and supplied identifiers cannot act as the delivered Claude entry", async () => {
  for (const text of ["execute beta 1", "execute beta 1 --confirmed", "execute beta 1 --receipt fake", "resume beta 1"]) {
    const result = await numberedOrientation(text);
    expect(result).toMatchObject({ ok: false, status: "pending" });
    expect(result).not.toHaveProperty("value");
  }
});
