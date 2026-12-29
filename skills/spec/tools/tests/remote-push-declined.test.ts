import { describe, expect, test } from "bun:test";
import { reply } from "../core/remote-push";

const REF = "refs/heads/main";
const result = (stdout: string, stderr = "") => ({ code: 1, stdout, stderr });
const to = "To https://github.com/o/r.git\n";

describe("reply", () => {
  test("a hook or rule on the server that turns the push down is a decline, with git's reason", () => {
    const stderr = "remote: error: GH006: Protected branch update failed\nerror: failed to push some refs\n";
    expect(reply(result(`${to}!\tabc:${REF}\t[remote rejected] (protected branch hook declined)\nDone\n`, stderr), REF)).toEqual({ kind: "denied", reason: "remote: error: GH006: Protected branch update failed" });
    expect(reply(result(`${to}!\tabc:${REF}\t[remote rejected] (pre-receive hook declined)\nDone\n`), REF)).toEqual({ kind: "denied", reason: "pre-receive hook declined" });
  });

  test("a lost race is not a decline", () => {
    expect(reply(result(`${to}!\tabc:${REF}\t[rejected] (stale info)\nDone\n`), REF).kind).toBe("conflict");
    expect(reply(result(`${to}!\tabc:${REF}\t[rejected] (fetch first)\nDone\n`), REF).kind).toBe("conflict");
    expect(reply(result(`${to}!\tabc:${REF}\t[remote rejected] (failed to update ref)\nDone\n`), REF).kind).toBe("conflict");
    expect(reply(result(`${to}!\tabc:${REF}\t[remote rejected] (incorrect old value provided)\nDone\n`), REF).kind).toBe("conflict");
  });

  test("a push that landed, or never reached origin, is not a decline", () => {
    expect(reply({ code: 0, stdout: `${to} \tabc:${REF}\t1..2\nDone\n`, stderr: "" }, REF).kind).toBe("confirmed");
    expect(reply(result("", "fatal: unable to access\n"), REF).kind).toBe("unknown");
  });
});
