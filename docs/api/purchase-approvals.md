# UC50 / UC58 purchase decisions and budget contract

| Route | Permission | Behavior |
| --- | --- | --- |
| GET `/api/purchase-approvals` | UC50 | Ordinary PO requests, current total <= MANAGER_PO_LIMIT. |
| GET `/api/large-purchase-approvals` | UC58 | Large PO requests, current total > MANAGER_PO_LIMIT. |
| GET either prefix `/:id` | Corresponding permission | Request, current PO/lines, version/expiry/self-request flags and monthly budget preview in a repeatable-read, read-only snapshot. Wrong authority scope returns 403. |
| POST either prefix `/:id/decision` | Corresponding permission | `{expectedVersion,decision:"APPROVED"|"REJECTED",reason}`. Reason 5–1000 trimmed characters. |
| GET `/api/purchase-budgets/current` | UC58 | Current Vietnam month and summary, chosen by the database clock. |
| GET `/api/purchase-budgets/:period` | UC58 | Read-only summary for YYYY-MM; year 0000 and invalid months rejected. |
| PUT `/api/purchase-budgets/:period` | UC58 | `{amount,expectedAmount,reason}`. Exact nonnegative decimal strings, <= numeric(18,2) range. expectedAmount is previous normalized allocation, null for missing, or literal `INVALID` to deliberately repair malformed configuration. |
| POST `/api/purchase-orders/:id/cancel-approved` | UC31 | `{expectedVersion,reason}`; conservative whole-commitment release before sending/receiving/financial obligation. |

All routes require an authenticated full-scope session. Mutations also require an active employee, valid X-CSRF-Token and UUID Idempotency-Key. Bodies reject unknown properties. Approval lists accept page (positive, <=999999) and status (empty/all, SUBMITTED default, APPROVED, REJECTED), page size 20, numeric request ID descending with counts/rows from one SQL snapshot. List authority threshold is read at request time; decisions revalidate it transactionally. Approval detail and budget GETs never write domain records.

Approval locks PO before request, checks independent actor against creator and requester, SUBMITTED state, expected/requested/source versions and expiry. It recalculates line totals, compares request/source amounts and any stored supplier/line/version snapshot, and rejects duplicate pending requests or received quantities. Legacy seed requests without full snapshots still require matching source/request versions, totals and consistent lines; snapshots present in new requests must match. Approval revalidates active supplier/products; explicit rejection can reject an inactive supplier/product without reserving money. Decisions increment PO version and set approved_at only for APPROVED. They never set SENT or create receipt, cash, stock or debt.

Both approval paths use the same monthly row lock and READ COMMITTED budget calculation. `approved_at=now()` and the budget period use the same database transaction timestamp. Configuration locks the monthly row, checks current commitments, audits prior summary/new configuration and rejects stale expectedAmount. A missing row insertion also uses a period advisory lock. Cancellation holds the same monthly lock before checking obligations/changing status. Final approval rows/audits remain protected by existing immutable triggers.

Budget summaries return period, timeZone, state (CONFIGURED/MISSING/INVALID), allocated (nullable), used, remaining (nullable, can be negative for preexisting overcommit), candidate, projectedRemaining, utilizationPercent and projectedUtilizationPercent (nullable). Money/percentages are decimal strings. Detail includes the PO value separately; a finalized request uses candidate 0.00, avoiding a second deduction. Decision result includes the post-commitment summary. Audit also retains the checked pre-commitment snapshot. Matching-key replay returns the original recorded result, not a fresh balance.

Business error envelope additions authorized by the budget decision:

| Code | HTTP | Effect |
| --- | --- | --- |
| PURCHASE_BUDGET_MISSING | 422 | No monthly allocation; no approval. |
| PURCHASE_BUDGET_INVALID | 422 | Malformed/negative configuration; no approval. |
| PURCHASE_BUDGET_EXCEEDED | 409 | Insufficient remaining budget; request stays SUBMITTED. |
| PURCHASE_BUDGET_BELOW_COMMITTED | 409 | Configuration would underfund commitments; unchanged. |

Other Foundation error codes/messages remain unchanged. DTO/key errors 400, no session 401, wrong permission/self/scope 403, missing request/PO 404, stale/final/state/payload conflicts 409. An explicit rejection is permitted without funded budget; budget failure never automatically rejects. Successful decisions/cancellation return 201; budget PUT returns 200. All mutations roll back source/request/budget/audit effects together on failure. No cached balance or network action occurs inside the transaction.

The budget configuration extension belongs to UC58, not UC62 (account locking). Existing permissions and role grants were not changed. UC31 now supports the manual-evidence SENT transition documented in supplier-send.md; this does not debit the commitment again. Provider delivery, sent-order cancellation, receipt/QC and complete WF03 acceptance remain pending.
