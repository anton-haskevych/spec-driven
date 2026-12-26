# Old sender replay

Used the second-sender test in delayed-ticks.test.ts with the command writing a fake origin and the queued tick in an independent SQLite hub. Swapped the two sender imports for the tools extracted from 93c3d22c. No live board was involved.

* Base sender refused the protected spec and sent beta. The task stayed open and the question was unchanged. The assertion on retained evidence failed because the displaced row was missing.
* Same base with only sync/send.ts from 203fcc5a retained the original evidence for both directions and sent beta. Its generic reason differs from the new writer's diagnosis. All 12 assertions passed with that distinction.
* The unprotected current tick planner accepted setup evidence as code until the commit check was added. The maintained test checks both directions, including the diagnosis.

A sender on an independent offline machine owns the only copy. Updating a different computer cannot recover a row the old sender has already deleted.
