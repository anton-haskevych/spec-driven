# Fresh Branch After Merge — Product Brief

## Who & what
Anton starts the next piece of a plan and wants the agent to get to work, also when earlier work of that plan has already shipped.
> "what the hell is this issue with the plugin? Have you had it before?"

## Why
Once a plan's work has shipped, the tool still sends new pieces to the place that shipped. It then tells the agent not to work there and to ask for a place again, and gives the same one. The agent stops and asks Anton where to work.
In one week this caught agents on eight plans. At least five got stuck. In one project about 25 open pieces would run into it today.

## What we'll build
- A piece of work whose old place has shipped gets a fresh one that starts from the newest version. Nobody is asked.
- This holds for every kind of work: designs, questions, checks and code.
- Agents never hear "try again" when trying again gives the same answer.
- Work that was left in the old place is not lost, and the agent hears about it.

## The real change
Where work happens is decided from what has already shipped, not only from the plan.

## Where it touches (product level)
- Agents starting a piece of work, by hand or in a crew
- The board, where it shows the place a piece will use
- What agents are told when a place is finished

## Out of scope
- Moving work whose place has not shipped yet
- Asking Anton to approve or name the fresh place
- Cleaning up old places
- Rewriting existing plans
