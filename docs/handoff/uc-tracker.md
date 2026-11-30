# 64 Use Case tracker

The source of truth for current implementation status is [uc-tracker.csv](uc-tracker.csv).
It contains all UC01–UC64 and the requested owner, module, backend, frontend,
database, test, branch, commit, PR, blocker and evidence columns. Names and owner
assignments were reconciled from the local business specification and task map.

Status values are `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED`,
`TESTED`, `MERGED`, and `VERIFIED`. A `TESTED` cell means that test coverage
exists for that aspect; it does **not** mark the whole UC accepted. A database
status of `IN_PROGRESS` reflects the present 57-table baseline while business
transaction and workflow verification remains outstanding. Every workflow cell
is `NOT_STARTED` until a complete workflow has evidence. No UC is `VERIFIED`.

At this checkpoint UC01–UC09 have partial backend, frontend and integration/E2E
evidence. UC10–UC64 have no implemented vertical slice. The tracker must be
updated after each business batch and checked against the 16 workflow matrix
before final acceptance.
