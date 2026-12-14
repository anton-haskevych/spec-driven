import { timedOutAfter } from "../core/run";
import { confirmedRequest } from "../launch/interactive-request";
import { receiveInteractiveLaunch } from "../runtime/codex/interactive-receiver";
import { runReceivedExecute } from "../runtime/codex/interactive-receiver-execute";
import { runNativeExecute } from "../runtime/codex/native-execute";
import { runManagedRequest } from "../runtime/codex/managed-request";
import { stubRunner } from "./stub-runner";

const [mode, ...args] = process.argv.slice(2);
const terminal = stubRunner([[["tmux"], mode === "timeout" ? { stderr: timedOutAfter(15_000) } : {}]]);
const result = mode === "receive" ? await receiveInteractiveLaunch()
  : mode === "execute" ? await runReceivedExecute()
  : mode === "direct" ? await runNativeExecute("alpha", "1")
  : mode === "managed" ? await runManagedRequest(args)
  : await confirmedRequest(args, undefined, terminal);
console.log(JSON.stringify({ result, calls: terminal.calls }));
