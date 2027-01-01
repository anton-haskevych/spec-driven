# Work Follows Changes — Product Brief

## Who & what
Anton runs many agent sessions side by side on one Mac. He wants the plugin's background work to cost almost nothing when nothing changed, and never to pile up.
> "how do we solve it once and for all and gain a 100x improvement for it?" (Anton, 2026-12-31)

## Why
On 2026-12-31 about 30 copies of one background job ran at the same time. They redid the same checks, got in each other's way and started over. The Mac was barely usable until they were stopped. A quick fix now allows one at a time, but each one still checks the whole board again.

## What we'll build
- When nothing changed, the background work does nothing.
- When one piece of work is merged, only what it belongs to is checked and updated.
- However many sessions are open, the background work is done once for the whole Mac.
- A large backlog, for example after an update of the plugin, is worked off quietly while everything else stays fast.
- A job that takes too long stops by itself and says so, and a new version that brings back the old cost is caught before it ships.

## The real change
The cost of keeping the board up to date follows what changed, and no longer the size of the board, the time that passed or the number of open sessions.

## Where it touches (product level)
- The board: merged and released work still shows up there, as fast as today or faster
- Every open session and overseer: they stop slowing each other down
- Updates of the plugin: no more load spike after one

## Out of scope
- Other things that slow the Mac: the file watcher of macOS, Chrome, Docker and unused app copies
- What counts as merged or released
- How the board looks
