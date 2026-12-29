import { expect, test } from "bun:test";
import { knownWorker } from "../crew/worker-identity";
import { workerStart } from "../crew/start-request";
import { checkAssignment } from "../runtime/codex/worker-history";
import { worker } from "./crew-native-fixture";

// Workers of 2.102.0 still run when a newer plugin looks after them, and theirs is compared word for word.
const REVISION = "sha256:" + "a".repeat(64), SKILL = "/plugins/2.102.0/skills/spec/SKILL.md";
const BRIEF = "You are a crew worker started by the overseer session codex-controller.\nSpec alpha · phase 1 · tree /lane\nMerge back to feat/alpha.";
const SENT = `Assigned crew member. Use the ordinary crew section in native-entry.md.
Request: execute alpha 1
Expected package revision: ${REVISION}
${BRIEF}
Assigned skill: ${SKILL}
Open this exact file first, even if discovery lists a newer alias. Use its sibling native-entry.md and its tools/codex.ts.
Keep the Expected package revision. If the assigned package is missing or mismatched, stop and preserve the assignment.`;

test("a worker's first message keeps the words that 2.102.0 sent and reads", () => {
  const { assignment } = knownWorker(worker("/lane"));
  if (!assignment) throw Error("no assignment");
  const content = (text: string) => [{ type: "text", text }, { type: "skill", name: "spec", path: SKILL }];
  expect(() => checkAssignment(content(SENT), assignment)).not.toThrow();
  expect(() => checkAssignment(content(SENT.replace("alpha 1", "alpha 2")), assignment)).toThrow("assignment changed");
  const { prompt, skill = "" } = workerStart({ runtime: "codex", cwd: "/lane", title: "alpha execute 1", revision: REVISION,
    request: { subCommand: "execute", spec: "alpha", target: "1", hold: false }, brief: { text: BRIEF, file: "" } });
  expect(prompt.replaceAll(skill, SKILL)).toBe(SENT);
});
