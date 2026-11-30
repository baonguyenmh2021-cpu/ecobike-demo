# UC49 test evidence

- Production build passes. Isolated local PostgreSQL backend regression: 94/94 pass. UC49 integration checks anonymous/customer refusal, manager permission and CSRF, invalid/non-authorized assignee, no resolution before assignment or reply, append-only reply, resolution and repeat safety.
- Cross-origin Chrome E2E: 18/18 pass with one worker. Manager lists, assigns, replies and resolves a real ticket; guest views only the history of a verified order. Five viewport widths were checked; 390px and 1440px list/detail screenshots were inspected. The mobile table was changed to labeled rows after screenshot review.
- UC49 remains `IN_PROGRESS`: real email delivery, assignment/notification operations and complete workflow acceptance are pending. No development database mutation or schema change.
