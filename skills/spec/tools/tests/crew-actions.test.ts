import { expect, test } from "bun:test";
import "../dispatch";
import { reachOf } from "../commands/crew/arriving-worker";
import { CREW_ACTIONS } from "../crew/crew-actions";
import { onlyLooks } from "../runtime/write-guard";

const those = (holds: (name: string) => boolean) => Object.keys(CREW_ACTIONS).filter(holds).sort();

test("the guard, the moves out of old files and the commands agree on what each crew command does", () => {
  expect(those((name) => onlyLooks(["crew", name]))).toEqual(["board", "check", "instructions", "overseer", "wait"]);
  expect(those((name) => reachOf(["crew", name]) === "every clone")).toEqual(["launch", "resume", "start", "tick"]);
  for (const name of ["toString", "tidy"]) expect(onlyLooks(["crew", name]), name).toBeFalse();
});

test("current and older overseers inspect the same plan without entering a write or move", () => {
  for (const prefix of [[], ["--before-start"], ["older-session"]]) {
    const direct = ["crew", "direct", "--spec", "alpha", ...prefix, "plan"];
    const preview = [...direct, "revise", "alpha", "--file", "draft.json"];
    expect(reachOf([...direct, "show", "alpha"])).toBe("nothing");
    expect(onlyLooks(preview)).toBeTrue();
    expect(onlyLooks([...preview, "--apply"])).toBeFalse();
    expect(onlyLooks([...direct, "show", "other"])).toBeFalse();
  }
});
