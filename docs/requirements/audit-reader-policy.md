# UC64 audit read policy

Original UC64/FR64: Admin filters immutable logs by actor/time/entity/action,
paginates and receives no secrets; GET must not modify audit/business records.

- Require actual concrete ADMIN + FULL + effective UC64 at the backend.
- Publish source IDs/time and reviewed public action/entity codes only. Preserve
  unknown legacy rows with explicit redacted names rather than deleting them.
- Never expose raw before/after JSON, credentials/session/OTP material, arbitrary
  user text/PII or financial amounts/costs through this permission. The original
  API reference lists metadata fields, not a raw JSON viewer.
- Keep filtering exact, bounded, parameterized and free of client authority
  flags. IDs are exact bigint text; order uses native columns, not shadow aliases.
- Vietnam calendar [from,to), count/rows/authorization in one RR READ ONLY
  snapshot. No audit-on-read, repair, overwrite, deletion or schema migration.
- Keep current57 tables and all immutable history. Test only the guarded local
  isolated database, preserving every original audit row and baseline constraint.

See docs/api/audit-reader.md and docs/testing/audit-reader.md for the precise
projection, legacy metadata behavior and actual verification evidence.
