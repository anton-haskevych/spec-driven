import type { Runner } from "../core/run";
import { claimRef } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";

const lost = { code: 128, stdout: "", stderr: "connection closed" };

export function transport(isolated: Runner) {
  const releases: string[][] = [];
  const attempts: string[][] = [];
  const mode = { afterRelease: () => {}, next: "normal", release: "normal", offline: false };
  const runner: Runner = { run(argv, options) {
    if (mode.offline && argv.some(arg => ["fetch", "ls-remote"].includes(arg))) return lost;
    if (!argv.includes("push")) return isolated.run(argv, options);
    if (argv.includes(":" + claimRef("alpha", "1"))) {
      releases.push([...argv]);
      const result = mode.release === "absent" ? lost : isolated.run(argv, options);
      mode.afterRelease();
      return mode.release === "lost" ? lost : result;
    }
    if (!argv.includes("--atomic")) {
      const saved = isolated.run(argv, options);
      if (mode.next !== "lost-note" || !argv.at(-1)?.endsWith(":" + RECORD_REF)) return saved;
      mode.next = "normal";
      return lost;
    }
    attempts.push([...argv]);
    const effect = mode.next;
    mode.next = "normal";
    if (effect === "rejected") {
      const refs = argv.slice(argv.indexOf("origin") + 1);
      const stdout = refs.map(spec => "!\t" + spec + "\t[remote rejected] (policy)\n").join("");
      return { code: 1, stdout, stderr: "rejected" };
    }
    if (effect === "absent") return lost;
    const result = isolated.run(argv, options);
    if (result.code || effect === "normal") return result;
    mode.offline = effect === "interrupt";
    return lost;
  } };
  return { releases, attempts, mode, runner };
}
