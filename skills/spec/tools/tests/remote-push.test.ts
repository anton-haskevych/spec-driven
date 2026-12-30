import { describe, expect, test } from "bun:test";
import { pushOutcome } from "../core/remote-push";

const REF = "refs/spec-claims/alpha/3";

describe("pushOutcome", () => {
  const result = (code: number, stdout: string, stderr = "") => ({ code, stdout, stderr });
  const to = "To https://github.com/o/r.git\n";

  test("a new, forced or deleted ref is pushed", () => {
    expect(pushOutcome(result(0, `${to}*\tabc:${REF}\t[new reference]\nDone\n`), REF)).toEqual({ kind: "pushed" });
    expect(pushOutcome(result(0, `${to}+\tabc:${REF}\te1a5f2d...41c76aa (forced update)\nDone\n`), REF)).toEqual({ kind: "pushed" });
    expect(pushOutcome(result(0, `${to}-\t:${REF}\t[deleted]\nDone\n`), REF)).toEqual({ kind: "pushed" });
  });

  test("a stale lease or a server-side rejection is refused", () => {
    expect(pushOutcome(result(1, `${to}!\tabc:${REF}\t[rejected] (stale info)\nDone\n`), REF)).toEqual({ kind: "refused" });
    expect(pushOutcome(result(1, `${to}!\tabc:${REF}\t[remote rejected] (failed to update ref)\nDone\n`), REF)).toEqual({ kind: "refused" });
  });

  test("no line for the ref leaves the push unconfirmed", () => {
    const outcome = pushOutcome(result(128, "", "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host\n"), REF);
    expect(outcome).toEqual({ kind: "offline", reason: "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host" });
  });

  test("only a definite answer for one destination settles a leased write", () => {
    const row = "=\tabc:" + REF + "\t[up to date]\n";
    expect(pushOutcome(result(1, row), REF).kind).toBe("pushed");
    expect(pushOutcome(result(0, row), REF, "refused").kind).toBe("refused");
    expect(pushOutcome(result(0, row + row), REF).kind).toBe("offline");
    expect(pushOutcome(result(1, "!\tabc:" + REF + "\t[remote failure] (no status)"), REF).kind).toBe("offline");
  });

  test("a line for another ref does not count", () => {
    expect(pushOutcome(result(0, `${to}*\tabc:refs/spec-claims/alpha/4\t[new reference]\n`), REF).kind).toBe("offline");
  });
});
