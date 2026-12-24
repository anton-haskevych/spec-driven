# PR Opening: Cloud Workers

## Spec state

Suggested split: A = one worker in the cloud, when asked (1 to 5) · C = a crew fills cloud workers by itself (7) · D = two shared
skills (8). Phase 6 opens no PR and needs A released, so A ships on its own: `crew start --spec cloud-workers --ship-alone A`.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] PR A: the existing launch, start, tick and brief tests pass without an edit
