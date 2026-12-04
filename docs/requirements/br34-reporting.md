# BR34 reporting trace

Canonical accepted business decision: [DEC-REPORT-01..05](reporting-recognition-policy.md). This document extends original BR34, without changing baseline57 or pretending missing sources are zero.

| Indicator | Source and rule | Current implementation |
|---|---|---|
| Net goods revenue | Eligible SALE/RETURN events, stored discounts, Vietnam [from,to); checked v_revenue_events/source proof | Shared UC52/UC44 source, safe Manager projection |
| Net COGS | Original order-item total and completed return COGS reversal, all required values present | Protected UC44 only; no current inventory revaluation |
| Cash | Posted source ledger, separate from revenue/expense/debt balances | UC44 ledger; UC52 validated sales receipts/refunds |
| Current debt | Stored total-paid, CUSTOMER/SUPPLIER, same snapshot asOf, CURRENT_BALANCE | Whole store; never historical/channel-filtered debt |
| Operating expense | Accountant-confirmed documents, service schedule, direct/shared channel, no payment duplication | Storage review required; amount null |
| Shared allocation | Month SALE after discount/before VAT/before RETURN; exact cents/residual; zero basis UNALLOCATED | Pure provisional policy unit tested; no confirmed persistence/closed month |
| Gross/operating profit, margin | Accepted DEC formulas, all source completeness, net revenue<=0 margin N/A | UC59 access/read/source acceptance remains pending; no fabricated result |
| Export/dashboard | Same snapshot definitions, filters/time/completeness, permission-safe projection | UC45/54 actual UI/export/parity gates pending |

No report writes source data. No discount/RETURN/refund is deducted twice. Incomplete COGS/returns, unresolved view proof, unassigned cash/source date and missing expense source are explicit. Internal management report only, not official financial/tax statement.
