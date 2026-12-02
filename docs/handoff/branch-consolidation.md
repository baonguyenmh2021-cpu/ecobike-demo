# Branch consolidation — 2 December 2026

`codex/fullstack-integration` contains the implementation through UC39/40/41 and the UC22 documentation commits `aaef424` and `7791ee3`. Their merge adds the PostgreSQL setup guide and links/evidence requirements; it changes no application source or schema. Existing unrelated local context and `.gitkeep` changes were preserved.

Reviewed the locally retained `origin/feat/member-Nguyen-customer` at `412ad30`. Its frontend uses `mocks/data`, stores a selected demo role in localStorage, clears a local POS cart after showing a success toast, and renders hard-coded dashboard figures. Those screens do not implement the real authentication, payment, stock or reporting workflows. They are excluded from the integrated application; no completed business slice was identified for direct reuse. Backend foundation/health capabilities already exist in the integration branch.

The legacy branch was not present on the remote when fetched. Its local branch and remote-tracking reference have been preserved; no branch was deleted or force-pushed during this consolidation.

The integrated branch is the shared runnable development version. Integration is distinct from UC acceptance: pending UCs remain IN_PROGRESS until their workflow and evidence requirements are satisfied. The user's latest direction assigns remaining work to the Nguyên session, superseding the historical parallel assignment.

Verification: reviewed the merge diff (documentation only), checked Git whitespace and ancestry, and preserved prior application test results without claiming a new runtime test run for a documentation-only merge. Prior application checkpoint: backend regression 103/103 and targeted debt Chrome E2E 1/1 passed; details in `docs/testing/debts.md`.
