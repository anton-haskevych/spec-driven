# Delayed takeover trace

Paths below are relative to `skills/spec/tools/` at 5c8c64b9.

`tests/simulator/carrying.test.ts:81-87` alternates two starting worlds. The reduced case starts with `computer()`. In `tests/simulator/events.ts:146-154` the person's new session starts a takeover. The job pauses in liveness and then before its push (`computer.ts:178-183`). In a direct replay of the nine steps, alpha 1 had no claim at the second pause. By step nine its local worker had ended and a started cloud worker held the claim.

`tests/simulator/play.ts:13-27` eventually calls `calm.ts:17`, which finishes the waiting job. Advancing it by hand showed the person's session replacing the cloud claim and renaming the cloud session. The first row change refused the new worker, but `computer.ts:200` retried without the original worker.

First test in `carrying.test.ts` will run the nine steps, resume the delayed job and compare the replacement's local and remote claim with what it held before resumption. The old code will report a different session and SHA. Continue through settlement with both cloud checks (`cloud-events.ts:128,175-178`). The random check alone has two starting worlds, so the named case fixes the initial one.
