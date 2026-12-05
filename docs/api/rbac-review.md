# UC61 RBAC configuration review (read segment)

`GET /api/admin/rbac` requires a live FULL session, effective UC61 and an actual
active, concrete ADMIN role. Inheriting Admin permissions is not an Admin role.
Responses are private/no-store; no query parameters or mutations exist at this exact GET route. Separate approved workflow endpoints are documented in docs/api/rbac-workflow.md.

The caller uses one REPEATABLE READ READ ONLY transaction for asOf, same-client
session/role checks, roles, permissions, role_inheritance and role_permissions.
IDs are exact bigint strings; SQL orders qualified native columns. The revision
is SHA256 of the ordered role/permission/edge/grant configuration plus native
latest immutable RBAC_APPLIED generation, preventing ABA restoration. It is not
a replacement for the future write authorization/version/approval protocol.

Response: mode READ_ONLY, asOf, revision, permission catalogue (id/code/module/
action), inheritance edges and roles (id/code/name/isAbstract, direct parents,
transitive ancestors, directPermissionIds, effectivePermissions with every
direct grant source role). A permission granted through a diamond appears once,
with all source roles retained. Abstract roles remain visible as technical
roles, never represented as assignable accounts. No users, account counts,
credentials, sessions, audit payloads or financial amounts are projected.

Iterative closure terminates on legacy self/cross cycles. diagnostics lists the
actual cycle member roles; affected descendants are flagged separately. No GET
repairs the graph or silently describes it as healthy. Existing runtime
RbacService.effectivePermissions is unchanged; SQL UNION also terminates on
cycles. Concurrent committed configuration changes are excluded from an already
established snapshot and visible, with a new revision, on the next read.

`/management/rbac` provides role selection and local permission-code/module/
action search, direct/inherited/source labels, abstract-role guidance, cycle
diagnostics, refresh, loading/error/empty/denied and invalid/missing role states.
Exact IDs survive URL and selection. Unknown/repeated/invalid local parameters
fail closed; changing filters never writes data or refetches the graph.

The graph-write workflow is now implemented separately; see docs/api/rbac-workflow.md.
This reader remains read-only and never authorizes a write from its revision
alone. Full WF16 acceptance/VERIFIED and controlled Owner bootstrap remain
separate gates. Baseline57 unchanged; expense persistence57->60 remains deferred.

Permission search keeps immediate local input so fast typing cannot lose characters
through asynchronous URL navigation; URL query synchronizes on blur/role change.
