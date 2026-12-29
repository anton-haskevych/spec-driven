# Overseer recovery

## Who & what
Someone who puts an overseer in charge of a crew expects one request to last through ordinary setbacks.

## Why
A worker finished its assignment, but the shared plan still showed the old result. The overseer stopped. The update arrived less than a minute later. The person had to repeat the request even though there was nothing for them to decide.

## What we'll build
- When a step stalls, the overseer finds out why, keeps independent work moving and checks when the affected work can continue.
- It tries the usual way to resume before reorganizing work. It keeps existing assignments and review groups when they still work.
- If the outcome is unclear, it checks what actually happened before trying again. It never starts the same work twice.
- If progress still depends on a person, it explains what is waiting, what it tried and the specific decision or help it needs.

## The real change
The overseer stays responsible for recovery until the assignment is complete, someone takes over or the person asks it to stop.

## Where it touches
Starting or resuming a crew, receiving finished work, and preparing the next batch for review after an earlier batch has shipped.

## Out of scope
Recovery grants no new permissions. A pause, a review hold, a required approval and a request to keep work in the cloud all stay in force. The crew never changes someone else’s work to get past a block.
