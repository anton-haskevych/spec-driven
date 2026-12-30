# Setup and Check Workers — Product Brief

## Who & what
Anton wants the overseer to give setup and check steps to its helpers, the way it gives them building steps.
> "I want smooth experience and overseer control rather than hacky session spawns uncontrollable to him. Also, I want these check phases to be runnable in cloud (if there are no limitations in cloud environment that would require local only)"

## Why
The overseer is refused when it gives a helper a step that builds nothing, such as sending a test email or looking whether something works. So it opened a window on Anton's screen that it could not follow, message or stop. What that window made also ended up among the finished work, where nobody can say who brought it.

## What we'll build
- Setup and check steps start by themselves in the background, with the same control as building steps.
- Each works in a place of its own. Its notes reach everyone. Leftover files are reported and never ship by accident.
- A step that broke off halfway is picked up by looking first at what already happened.
- Checks also run in the cloud. Setup runs there when the overseer chooses it.
- An overseer is led back to its own helpers when it tries to open a window.

## The real change
What kind of work a step is decides who can do it. Whether it ships is a separate question.

## Where it touches (product level)
- The overseer, when it starts, follows and reports steps
- Helpers on this computer and in the cloud
- What is counted before finished work ships

## Out of scope
- Questions only a person can answer, and design steps
- Setup that goes to the cloud by itself
- Sorting all old steps at once
- Approvals: what needs Anton's yes today still does
