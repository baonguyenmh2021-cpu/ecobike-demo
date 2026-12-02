# UC38 accounting invoice lookup

UC38 exposes read-only endpoints independent of UC22 issuance permissions:

- `GET /api/accounting/invoices?page=1&q=INV&invoiceType=ORIGINAL`
- `GET /api/accounting/invoices/:id`

Both require a session with UC38. The list includes ISSUED internal documents, 20 per page, ordered by issued_at descending (nulls last), then numeric id descending. Optional search (maximum 80 characters) matches a literal substring of invoice code or order code. Order code prefers the issued snapshot; it does not silently replace historical values with a subsequently edited live order. Optional invoice types: ORIGINAL, ADJUSTMENT, REPLACEMENT. Listing does not add support for issuing replacement documents.

The list returns stored total, VAT, discount, parent linkage and issuance date. Detail uses the same immutable snapshot projection as UC22, with operationKey/fingerprint removed. Invalid filters/pages/IDs return 400; missing or non-issued detail returns 404. Reads do not update invoice, order, payment or tax values. UC38 does not grant permission to POST the UC22 issuance endpoint.

Frontend: `/management/accounting/invoices` and `/management/accounting/invoices/:id`. Staff can open an adjustment's original using the UC38 read route. The existing print button remains available; these are internal documents, not legal electronic invoices.
