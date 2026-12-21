# Build Pipeline use cases

The README covers /factory and /review-factory. Bindings live in test/{flow,render,board,run-flow,rerev}.test.* alongside their fixtures. The board uses a simulated host. Production job and review transitions run without starting agents or publishing drafts. Detailed checks for settings, door rules, budgets, evidence, diagrams, posting and author preferences remain in test/{settings,door-rules,budget,review-factory,rerev}.test.ts.

Run `bun test` as in module CI. Each scenario below names a journey in its linked feature.

## [Find a job and inspect its files](../behaviour/board.feature)

- Open an in-scope card and confirm approval

## [Decide when to review again](../behaviour/follow-up.feature)

- Wait until all discussions are resolved

## [Build and decide what lands](../behaviour/jobs.feature)

- Choose reviewers and fix only required points
- Keep control when main moves
- Return work and resume with next
- Allow automatic merge for this project

## [Review a pinned change](../behaviour/reviews.feature)

- Accept a proposed checklist and release the draft

## [Map an issue to a board](../behaviour/tracker.feature)

- Confirm a mapping before moving a linked issue
