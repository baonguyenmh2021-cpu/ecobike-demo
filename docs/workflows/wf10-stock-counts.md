# WF10 inventory and stock count segment

Status IN_PROGRESS. UC27 receiving/QC, UC28 issue and UC29 alerts already have their own evidence. This document records only the new UC30 count-authoring segment, not full workflow acceptance.

Warehouse selects existing inventory SKUs -> backend captures immutable counters/version/physical serial snapshot -> warehouse enters actual quantities and observed frames -> backend revalidates current source -> DRAFT with aggregate and per-unit observations -> creator explicitly submits -> current source/original proof/rows revalidated -> one frozen STOCK_COUNT/OWNER request and SUBMITTED. Owner independently approves every count under the user's4 December decision; Owner decision/application are not implemented by this first segment.

No stock is adjusted at draft/submission. No reservation/quarantine release, invented unit/QC/cost, stock movement, order/debt/cash write or fictitious approval. Version or serial changes require recount; errors retain observations and reason, explicit recapture clears frontend attestation. Original draft/submitted/audit evidence remains. See docs/requirements/stock-counts-business-rules.md, docs/api/stock-counts.md and docs/testing/stock-counts.md for limits and actual gates.
