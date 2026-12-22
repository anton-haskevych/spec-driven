# Fast Spec Operations — Product Brief

## Who & what
Anton and his agents want instant answers to "what's ready, who has it, and what's next?", in CRM and in the plugin's own project.

## Why
Agents ask this all day, and every answer is worked out from scratch. In CRM the full list takes about 14 seconds. Last week the commands that depend on it took roughly 100 minutes of agents' time. The delay also slows work on the plugin itself, which slows everything built with it.

## What we'll build
- The picture of the work stays ready on each Mac and refreshes when something changes, with a regular refresh as a backup.
- Questions are answered from that picture in about a second, for one session or many at once.
- Each answer says how old its picture is.
- Checking a crew, starting a worker, viewing a plan, choosing the next phase and listing work all speed up together.

## The real change
From working out the whole picture for every question, to keeping it up to date and simply reading it.

## What must stay true
- Claiming or starting work still checks the live state first, so nothing starts or sends twice.
- If the saved picture is missing, damaged or wrong, it is rebuilt automatically. Nobody has to fix it.
- It works in any repository, a company's private one included, with nothing to set up and no server.
- Sessions on older plugin versions keep working beside newer ones.
- No new commands or steps for Anton.

## Out of scope
- Changing how crews own workers and places, or how claims and notes are saved. Those come later.
- The test suite, merging Claude and Codex code, and CRM features.
