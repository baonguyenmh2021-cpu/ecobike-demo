# UC20 test evidence

- Production build passes. Isolated PostgreSQL backend regression: **95/95 pass after the expiry-worker correction**.
- UC20 integration checks anonymous/customer denial, staff permission and CSRF, two concurrent confirmations (one change), no duplicate stock reservation, expired hold, missing delivery address, absent COD, and preservation of a confirmed hold during expiry sweep.
- Cross-origin Chrome E2E: **19/19 pass after the expiry-worker correction**. The live staff listing and confirmation were observed at five widths, with 390px and 1440px screenshots inspected.
- UC20 remains `IN_PROGRESS`: refusal with reason, serial assignment, picking, handoff via UC28/32, and full workflow acceptance remain. The development database and baseline schema were not changed.
