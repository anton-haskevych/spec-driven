# Work Kinds: Product Brief

## Who & what
Anton wants every idea, card, spec, phase and task to say what kind of work is left, and wants to repeat the December 2026 customer-promises review whenever needed, about once a month.

## Why
- "Right now it just produces confusion about which task is done and what is left." (2026-12-25)
- That review took three long sessions and hand-made lists. Of 147 pieces of work, 88 needed coding, 46 didn't, and 13 were already live.
- Coding, checking and asking someone "are fundamentally different things, and I don't want agents to be blocked on those." (2026-12-25)

## What we'll build
- **Four kinds of work, never mixed in one phase:** code · set up (no code) · check · ask or tell someone.
- **Live is a status, not a kind:** people can use it today. Merged is not enough.
- **"What's left" is answered by kind,** with code first. A finished build never looks unfinished because a message or a check is open.
- **Agents keep coding.** Open setup, checks and messages don't hold up code. If code truly needs a person's answer, that wait is shown with the reason, and agents take other code meanwhile.
- **A review Anton starts by asking,** with a period and sources: read everything said, group it, match it to the board, check each piece against what is live, try to prove each answer wrong, update the board piece by piece, and show one page split by kind. The next review continues from the last one's cutoff.

## The real change
The kind of work becomes a fact the plugin knows and acts on, instead of something each agent guesses from the wording.

## Where it touches (product level)
- The board, the lists, a spec's progress, and what crews pick up
- Writing, reviewing, running and handing off specs, and capturing ideas
- Each project names its own sources, customers and rules for the review; CRM Dance is the first

## Out of scope
- Sorting all old specs at once: they get a kind when touched or reviewed
- Running the review on a schedule, or sending messages to customers
- Cards that only say "tell the client": those stay off the board
