# Bank transfer confirmation gate — 22 December2026

The existing UC12 contract requires reconciliation before Sales confirms a bank-transfer order, including collection at the store. Review found that `StaffOrdersService.confirm` checked checkout preference only for unpaid DELIVERY orders. A real HTTP/PostgreSQL regression reproduced unpaid PICKUP/BANK_TRANSFER being confirmed with200 instead of409.

The fix reads the original checkout preference for every unpaid order while holding the existing order lock, refusing BANK_TRANSFER until the payment workflow records full payment. Existing delivery/COD validation, live holds, permissions, CSRF, stock/serial and financial writes remain owned by their original services. PAY_AT_PICKUP may still be confirmed unpaid for preparation; confirmation is not a payment receipt or customer handover. Status/code/error envelope remain unchanged; no schema/contract/authority expansion.

## Evidence

- Red regression: `logs/submission-readiness-bank-red.log`, PICKUP returned200 instead of409 on the prior compiled source.
- Guarded local57-table PostgreSQL: `staff-order-bank-gate.integration.test.cjs` passes for PICKUP and DELIVERY, customer/CSRF denial, unchanged order/hold/inventory/audit/payment/cash on rejection, actual Accountant bank reconciliation, successful Sales confirmation, unchanged replay and unpaid PAY_AT_PICKUP preparation. Records are retained; no audit or ledger repair.
- Final selected backend regression: eleven files22/22 PASS in67649.2633ms, no skips; `logs/submission-readiness-bank-regression.log`. Initial ten-file run19/20 had a checkout process exit, isolated checkout2/2 and the unchanged complete rerun21/21 then passed; original logs retained. This is not the whole backend suite.
- Root build PASS (Vite5.29s). Release Chrome12/12 PASS1.1m includes auth, checkout, order history, bank transfer before/after reconciliation, warehouse/shipping, original/adjustment invoices and warranty/exception. Earlier11/12 had ECONNRESET during warranty fixture setup; the complete run passed without retries in business requests, altered assertions or timeouts. Browser follow-up2/2 PASS14.9s adds five-width Axe/overflow for denied bank confirmation; screenshots390/1440 actually observed. `logs/submission-readiness-final-browser.log`, `logs/submission-readiness-post-browser.log`; strict affected E2E types PASS. Cloud/bootstrap/Vercel guard units9/9 PASS without provider mutations.

Fixtures run only on guarded localhost `ecobike_test_codex_nguyen_finance_20261202`; all ordinary workers are off. Neon checks are READ ONLY. Cloud deployment, real payment evidence and the missing online pickup handover/cash-at-pickup completion remain separate gates. Do not mark all of UC12/20/32 or64UC VERIFIED from this correction.

After fast-forward integration of03b06f2, the complete selected browser run passed12/12 again in1.1m (`logs/submission-readiness-post-integration-browser.log`). Only owned test servers stopped; local demo API refreshed with original private settings and disabled workers. This does not execute a financial workflow on Neon.
