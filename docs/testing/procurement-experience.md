# Procurement mutation recovery

UC31 detail is now keyed by PO identity. Changing orders discards old form/operation state; late callbacks cannot display old success/errors or refresh the next order. Session preflight rechecks mounted scope before sending a write. Shared session handling processes current read/write auth failures while superseded reads remain ignored.

Submit, approved cancellation and manual supplier-send retain their original payloads, exact monetary values, version checks and idempotency fingerprints. Immediate action locking rejects overlapping submissions. A transport/5xx/409 failure requires a successful explicit detail read before another write; no business request is automatically retried. Unchanged explicit retries retain the original key. Unknown transport errors get Vietnamese uncertain-result guidance, not raw browser exception text. Successful server proof remains visible if the follow-up read fails; one live status is exposed while that proof is shown.

This is frontend recovery, not a new supplier delivery/PO cancellation workflow or approval bypass. No API/schema/security contract changes, budget/stock/cash writes from UI timers, external delivery claims or receipt/financial history repair.

Evidence:

- `procurement-experience.test.tsx`: ten cases cover all three actions across late success/navigation, navigation during session preflight, duplicate submit, uncertain-result read gate/key retention, and confirmed proof after a failing read. Component doubles are isolated tests only.
- Full frontend regression: 29 files, 172/172 PASS in 289.36s (`logs/group-closure-full-components.log`), before final uncertainty-copy/brief-success-state refinement. Final scoped component/type/build runs are recorded separately.
- Real Chrome procurement sweep: 5/5 PASS in 2.2m (`logs/procurement-experience-20261213-browser.log`): new committed-submission response loss plus draft submission, UC50/58 budget decisions and manual supplier send/inbound tracking. Original guards/assertions retained.
- The new browser case proves one submitted PO/version 2/exact total and exactly one approval after a committed response is lost. A duplicate click issues no extra submission; explicit reload shows SUBMITTED, removes the old action and preserves the snapshot. API returns real responses against isolated PostgreSQL; no production mocks.
- Uncertain PO detail passes full-page Axe and overflow at 390/768/1024/1440/1920. Actual 390/1440 screenshots observed; raw transport copy was then refined, so final screenshots/read checks belong to the subsequent integrated sweep. No formal screen-reader certification claim.
- Final copy/state refinement: targeted components 10/10 PASS in 33.23s, strict types and root build PASS (`logs/procurement-experience-final-components.log`, `*final-types.log`, `*final-build.log`). Final real committed-response-loss Chrome case 1/1 PASS in 27.8s (`logs/procurement-experience-final-20261213-browser.log`), including exact Vietnamese uncertainty copy, one approval, reload state and all five Axe/overflow widths.

Cross-group backend workflow recheck: seven existing files, 13/13 PASS in 101789.2395ms (`logs/group-closure-workflows-20261213.log`), sequential Node tests against the guarded local 60-table test database with workers off. Covers online/POS/procurement/aftersales/identity/catalog/finance/reporting journeys. WF10 is explicitly an implemented segment, not proof of all WF10 alternatives or complete 16-workflow acceptance. Backend was not rebuilt while tests ran.

Still open: draft editing/cancellation, supplier-return/price-variance and financial closure alternatives, complete per-UC/WF03 acceptance, final manual evidence checks. These cannot be marked done solely because happy paths pass. Development database and unrelated workspace changes remain untouched.

Source: https://github.com/baonguyenmh2021-cpu/ecobike-demo/commit/6d1b3cf4d2fd4287c02267f755f04a5655343e9f on `codex/nguyen/procurement-experience`, pushed and fast-forward integrated. An explicit integrated sweep of 24 spec files / 35 Chrome cases is running; outcome is not yet claimed. Runtime uses this compiled backend/frontend source; do not rebuild backend or change frontend source during the sweep.
