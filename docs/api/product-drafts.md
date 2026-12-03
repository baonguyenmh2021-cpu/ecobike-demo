# UC26 technical SKU drafts

All routes below use `/api/staff/products`, require UC26 (baseline WAREHOUSE_STAFF), session and active employee. Writes also require CSRF and UUID Idempotency-Key. IDs are positive bigint strings. Existing public catalog APIs are unchanged and exclude DRAFT/PENDING_APPROVAL SKUs.

| Method/path | Input and behavior |
| --- | --- |
| GET `/options` | Categories, technical type codes and active brands. No query parameters. |
| GET `/warranty-policies` | Existing approved policy versions, months, terms and effective date; read only. |
| GET `?q=&status=&page=1` | Literal case-insensitive SKU/name substring, q ≤100; optional DRAFT/PENDING_APPROVAL/ACTIVE/INACTIVE. True total, 20 rows, numeric ID descending. |
| GET `/:id` | Technical fields/specs, image metadata, current read-only price/warranty and latest approval ID/status/use case plus frozen proposedPrice/effectiveAt/warrantyPolicyVersion summary. No internal storage key/idempotency fingerprint. |
| POST `/` | Technical body below; server creates DRAFT/version 1 with required schema price placeholder 0 and no applied warranty. |
| PATCH `/:id` | Full technical body + expectedVersion and reason (5–1000 characters). Only an unreferenced current DRAFT can change; price, cost and warranty fields are never assigned. |
| POST `/:id/images` | expectedVersion, imageUrl (HTTPS, no userinfo, ≤1000), nonempty altText ≤255, isPrimary boolean. Metadata reference only; first image is primary. Max 20. |
| DELETE `/:id/images/:imageId` | JSON expectedVersion. Unlink only that draft's image metadata; no external file deletion. Removing primary promotes the next sort order. |
| POST `/:id/submit` | expectedVersion, proposedPrice (decimal string, 1–16 integer digits, ≤2 decimals, ≥1), effectiveAt (future ISO timestamp with timezone), warrantyPolicyVersion, imagesMatchSku=true, reason. Complete source/package checks, immutable UC55/OWNER request and PENDING_APPROVAL transition in one transaction. No activation. |
| POST `/:id/price-proposals` | ACTIVE SKU only: `{expectedVersion,proposedPrice,effectiveAt,reason}`. Version1–2147483644 leaves room for proposal/decision/application increments. Price/date/reason validation as above; no policy/status/spec assignment fields accepted. Snapshot current source/policy (including explicit NULL), refuse unchanged price/in-flight product request/unapplied history, create PRODUCT_PRICE_CHANGE for Owner, increment version and retain ACTIVE/current price/policy. |

Technical body: `{sku,name,productKind,categoryId,brandId,vehicleTypeId,description,color,bicycleSpecs,electricSpecs}`. Nullable IDs must be explicit null; VEHICLE requires vehicleTypeId and ACCESSORY requires null. SKU/name trim nonempty, max 80/255; description max10000, color80. Unknown body fields are rejected, including status/listPrice/warranty and nested motorWarrantyMonths.

bicycleSpecs: null or `{frameMaterial,gearCount,brakeType,frameSize,wheelSizeIn}`. electricSpecs: null or `{batteryType,voltage,capacity,motorPower,rangeKm,requiresPlate}`. Strings/integers follow baseline precision/length bounds; optional draft fields may be null. Numeric decimals are strings, not floating-point money. Inapplicable spec groups are rejected. Electric warranty is owned separately and retained by technical updates.

Malformed validation/query/IDs/key 400; missing session 401; scope/employee/CSRF 403; source or scoped image missing 404; duplicate SKU, stale version, incompatible references/status, incomplete submission, missing/not-yet-effective policy, past activation or changed successful key payload 409. No product DELETE endpoint. The existing Foundation error envelope remains unchanged; reload after conflicts before resubmitting. Same successful operation returns its frozen result, including the pre-change snapshot on edit/remove/submit; normal detail reads return current data only.

Lock order: operation-key advisory lock → active employee share lock → product row → reference/spec/image/policy checks → approvals owner service → source/version → immutable operation audit, on the same PoolClient. No new schema, role grants or development seed updates. User authority decision and remaining scope are in [product activation policy](../requirements/product-activation-policy.md).

ACTIVEs may now submit separate PRICE_ONLY proposals without technical editing. Existing draft/image APIs remain DRAFT-only. The latest approval summary adds approvalType, with read-only proposed price/date/policy context. An existing approved unapplied schedule cannot be replaced through this route. Owner rejection retains ACTIVE; warehouse may submit a fresh request afterward. The new price has no effect on existing orders and current policy/default fields remain intact. See [active-SKU repricing](../requirements/active-sku-repricing.md).
