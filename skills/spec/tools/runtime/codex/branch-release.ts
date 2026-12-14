import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { stateDirIn } from "../../core/git";
import type { discoverNativeStep } from "./native-pickup";

type Native = Extract<Awaited<ReturnType<typeof discoverNativeStep>>, { ok: true }>["value"];
type Step = Pick<Native, "common" | "file"> & {
  base: Pick<Native["base"], "cwd" | "target">;
  selection: Pick<Native["selection"], "codexRoot">;
  captured: Pick<Native["captured"], "binding" | "priorApproval">;
};
type Publication = { head: string; work: string; main: string; path: string; note: string };

export const releaseAnswer = "Yes, release only";
export const publicationAnswer = "Yes, publish and hand off";
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function receipts({ common, file }: Step) {
  const files = [stateDirIn(common, "writer-floor.json"), file, file + ".success", file + ".installed", file + ".handoff"];
  return files.map(path => {
    const info = lstatSync(path, { bigint: true });
    if (!info.isFile() || info.nlink !== 1n) throw Error("unverified handoff receipt");
    return [info.dev, info.ino, info.ctimeNs, info.size].map(String);
  });
}

export async function priorBranchApproval(step: Step, entryTurn: string) {
  const { captured, base: { cwd, target }, selection: { codexRoot } } = step;
  const { spec, phase, branch, defaultBranch } = target;
  const read = () => captured.priorApproval(entryTurn, publicationAnswer, true);
  const prior = await read();
  if (!prior?.messages) return;
  const canonical = prior.executionPath === join(codexRoot, "skills/spec/SKILL.md");
  if (!canonical && prior.executionPath !== join(codexRoot, "skills/spec-handoff/SKILL.md")) return;
  if (prior.requestHash !== hash((canonical ? "handoff " : "") + spec + " " + phase)) return;
  const identity = receipts(step);
  const intact = () => isDeepStrictEqual(identity, receipts(step));
  return {
    prior, intact,
    current: async () => isDeepStrictEqual(prior, await read()) && intact(),
    matches: (text: string) => prior.questionHash === hash(text),
    question(publication: Publication) {
      const { head, work, main, path, note } = publication;
      const check = hash([captured.binding, prior, identity, publication]);
      return [
        "Release this session’s claim for " + spec + " phase " + phase + " in " + JSON.stringify(cwd) + "?",
        "Origin already has the work commit " + work + " and note commit " + head + " on " + JSON.stringify(branch) + ".",
        "Note at " + JSON.stringify(path) + " " + JSON.stringify(note),
        "Origin/" + defaultBranch + " remains at " + main + ".",
        "Only the existing claim will be released. No commits will be sent.",
        "Reply “" + releaseAnswer + "” to confirm.",
        "Release check " + check,
      ].join("\n");
    },
  };
}
