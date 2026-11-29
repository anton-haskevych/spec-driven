import { describe, expect, test } from "bun:test";
import { parseJson } from "../core/json";

describe("parseJson", () => {
  test("returns the parsed value for valid JSON", () => {
    expect(parseJson('{"a":[1,"x",null]}')).toEqual({ a: [1, "x", null] });
  });

  test("returns undefined instead of throwing on malformed text", () => {
    expect(parseJson("{not json")).toBeUndefined();
    expect(parseJson("")).toBeUndefined();
  });
});
