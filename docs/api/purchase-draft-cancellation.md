# UC31 unused draft cancellation

Additive `POST /api/purchase-orders/:id/cancel-draft` accepts `{expectedVersion,reason}` with full authenticated UC31 permission, an active employee, CSRF and UUID `Idempotency-Key`. It does not change the existing create/submit/approved-cancellation contracts.

Version is a JSON integer 1..2147483647. Reason is a trimmed string of 5..1000 Unicode characters; ordinary multiline text is retained, unsafe controls refused. Unknown properties, client status/authority flags and invalid IDs/keys are rejected.

An eligible PO must be DRAFT at the requested version, have no approved_at, have room to increment its native integer version, and have no approval request, received quantity, receipt, shipment, PO debt/cash or PO stock movement. Legacy inconsistent references stay blocked for reconciliation. Inactive supplier/product does not prevent retiring an otherwise unused draft; neither is reactivated.

The caller transaction uses operation key -> shared RBAC graph -> actor user SHARE -> live FULL/UC31 -> employee SHARE -> PO UPDATE locks. Live session/permission is checked again immediately before the mutation after any PO-lock wait. Cancellation sets CANCELED and increments version once, retaining total, creator, lines and immutable operation proof. It creates no approval, budget commitment/release, receipt, stock/cash/debt or external notification.

Response is 201 `{id,status:'CANCELED',version,total}` with exact decimal total. Same actor/key/normalized intent replays the original result; changed reason/version/actor conflicts. A new key cannot cancel an already canceled or submitted PO. Concurrent cancellation/submission serializes on the PO and only one transition wins. Unexpected failures roll back state and operation audit together.

Errors use the existing Foundation envelope: 400 validation/key, 401 invalid/expired/revoked session, 403 permission/scope/CSRF, 404 absent PO, 409 stale/state/downstream reference/employee conflicts. No new public error code or schema change.

Private PO detail adds optional `cancellation:{kind,reason,actorId,recordedAt}` from the matching immutable DRAFT/APPROVED cancellation operation at the current PO version. It returns curated fields, not raw audit JSON or operation keys; unmatched legacy proof yields null without repair. Native audit ID ordering selects the original operation, and prior approval/transmission history remains intact.

The DRAFT detail offers a collapsed cancellation section with required reason. It retains the established navigation/duplicate-action/read-recovery guards and key retention. Unknown transport requires an explicit fresh detail read before another write. CANCELED detail offers no submit/cancel action and displays source-backed reason/actor/time in Vietnam time. Confirmed cancellation proof remains visible if a subsequent read fails. See [procurement recovery](../testing/procurement-experience.md) and [draft acceptance](../testing/purchase-draft-cancellation.md).
