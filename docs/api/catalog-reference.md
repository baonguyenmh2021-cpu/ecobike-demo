# Public catalog reference API

These read-only endpoints require no session. They return data from the baseline PostgreSQL tables; no demo fixture is embedded in application code.

| Route | Response |
|---|---|
| `GET /api/categories` | `{data:[{id,name,parentId,children:[...]}]}`; a nested tree of `product_categories` |
| `GET /api/brands` | `{data:[{id,name}]}`; only brands with `status='ACTIVE'` |
| `GET /api/vehicle-types` | `{data:[{id,code,name}]}` |

Ordering is by name then ID at each level. Category tree construction rejects missing parents and cycles instead of silently dropping nodes. PostgreSQL count comparison and tree checks run in `backend/test/catalog-reference.integration.test.cjs` against the isolated test database.

These services support UC04/UC05 and UC26. Product results, images, prices, stock tiers and frontend filters are separate work; no business UC is marked complete from these endpoints alone.
