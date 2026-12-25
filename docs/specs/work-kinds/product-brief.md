# Work Kinds: Product Brief

## Who & what
Anton wants every idea, card, spec, phase and task to say what kind of work is left.

## Why
- "Right now it just produces confusion about which task is done and what is left." (2026-12-25)
- In the December 2026 review of customer promises, 88 of 147 pieces of work needed coding, 46 didn't, and 13 were already live. The board couldn't show that, so it was sorted by hand.
- Coding, checking and asking someone "are fundamentally different things, and I don't want agents to be blocked on those." (2026-12-25)

## What we'll build
- **Four kinds of work, never mixed in one phase:** code · set up (no code) · check · ask or tell someone.
- **Live is a status, not a kind:** people can use it today. Merged is not enough.
- **"What's left" is answered by kind,** with code first. A finished build never looks unfinished because a message or a check is open.
- **Agents keep coding.** Open setup, checks and messages don't hold up code. If code truly needs a person's answer, that wait is shown with the reason, and agents take other code meanwhile.

## The real change
The kind of work becomes a fact the plugin knows and acts on, instead of something each agent guesses from the wording.

## Where it touches (product level)
- The board, the lists, a spec's progress, and what crews pick up
- Writing, reviewing, running and handing off specs, and capturing ideas

## Out of scope
- Sorting all old specs at once: they get a kind when touched or reviewed
- The review of meetings, messages and the board: that is its own spec, `pipeline-review`, which uses these kinds
- Cards that only say "tell the client": those stay off the board
