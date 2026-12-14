import { expect, test } from "bun:test";
import { resumeChoice } from "../runtime/resume-choice";

test.each(["yes", "Yep!", "Sounds good", "let’s do this", "do it", "go ahead", "that one", "ok, proceed",
  "please start", "yes, resume", "the next one", "phase-3a", "3a", "do this phase", "implement"])(
  "selects only the offered work with %s", text => expect(resumeChoice(text, "3a")).toBe("3a"));

test.each(["actually let’s do phase 4 first", "4", "Phase 4 instead", "Let's go with 4", "do phase 4 please"])(
  "recognizes a single alternative with %s", text => expect(resumeChoice(text, "3a")).toBe("4"));

test.each(["", "1 or 2a", "2a?", "yes, later", "yes, resume and publish", "why phase 1", "yes\nwait",
  "not phase 1", "compare phase 1", "hold on", "load", "context only", "start after review", "sync", "Yes, sync",
  "let’s discuss 1", "phase 1 and 2", "please take over", "1:2"])(
  "leaves discussion or expanded scope pending with %s", text => expect(resumeChoice(text, "1")).toBeUndefined());

test("only the separate sync decision has sync authority", () => {
  for (const reply of ["Yes", "that one", "2a", "Yes, resume", "go ahead", "Yes, start"])
    expect(resumeChoice(reply, "1", "sync")).toBeUndefined();
  expect(resumeChoice("Yes, sync", "1", "sync")).toBe("1");
});

test("first start does not silently reinterpret resuming prior work", () => {
  expect(resumeChoice("Yes, resume", "2", "start")).toBeUndefined();
  expect(resumeChoice("Go ahead", "2", "start")).toBe("2");
});
