# Firestore-only production cutover — controlled runbook

Status: **BLOCKED — DO NOT DEPLOY/ACTIVATE**. Branch: `validacao-firestore-only`.

## Verified inventory (2026-12-30)

- Firebase project: `cd-produtividade`, Firestore `(default)`.
- Existing administrator marker: `config/firestore_only_bootstrap_v1`, version 2 (identity-locked to existing admin).
- Existing supervisor collection: 8; separator roster: 19, preserved.
- Nine non-box `_operational_v1` documents bootstrapped create-only (empty operational histories, existing separators preserved).
- Initial immutable box archive: **42,143** rows, 57 pages, digest
  `b0b6e270f584d2d3a564535ffe66bd792dc431ddd2c066dfeacfafab710bde06`.
  This archive is *preliminary*, **NOT authoritative**.
- Independently inspected Redis source (read-only):
  `base:caixas:v2` has 41,687 box rows with 2 metadata fields;
  `base:caixas:redis_primary:v1` has **877 box rows**, 6 receipts and 4 metadata fields.
  The archived overlay has only 456 rows and 5 receipts. **421 additional box
  records** therefore require reconciliation; expected merged count is **42,564**
  *only if source uniqueness and data consistency checks pass*.
- SharePoint: 5,614 pending UPSERT events held for reconciliation. Never unlock
  or dispatch automatically; do not delete, replace or blindly deduplicate.
- Render: `gestao-produtividade-cd`, service `srv-dac2qh67bikc73eo1rl0`,
  production branch `main`, autoDeploy off. Deployment unchanged.

## Non-negotiable prerequisites

1. **Reconcile latest Redis box source.** Use the read-only mode of
   `scripts/firestore-reconcile-redis-boxes.mjs`. It checks live Redis baseline
   and overlay rows against the historical preliminary archive, source revisions,
   receipt counts, all IDs/codes and source metadata before AND after scanning.
   Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` only in the
   operator's own protected Cloud Shell environment, never in GitHub/chat/logs.
   `--stage` creates a separate candidate in `_migration_caixas_reconciled_pages`;
   it **does not** publish operational authority.
2. **Freeze writes at old source at cutover, then reverify** baseline + overlay
   revision, counts, receipts and canonical candidate digest. If source changes,
   reject the candidate and restage. A read-only match while traffic continues
   is not a cutover certificate.
3. **Implement and test production manifest publication.** Existing page adapter
   is intentionally emulator-only. A real activation requires a durable,
   explicit manifest in `_operational_manifest_v2/caixas_base`, consistent
   immutable pages, and CAS publication with source freeze/certificate checks.
   There must be no giant `_operational_v1/caixas_base` snapshot.
4. **Migrate all critical write paths before lifting startup guard**:
   `FIRESTORE_ONLY_NOT_READY` (startup), `FIRESTORE_ONLY_LANCAMENTOS_WRITE_NOT_MIGRATED`,
   `FIRESTORE_OPERATIONAL_ADMIN_REMOVAL_NOT_READY` and any remaining Redis,
   filesystem, or RAM-only acknowledgments. Review route-level authorization,
   receipts, launch transfers/deletions, resets, idle times, box imports and
   picking. All acknowledgments need durable Firestore transaction semantics.
   Interval exclusions now have a Firestore-only CAS ledger; confirm its emulator
   and TypeScript tests before considering that path migrated.
5. **SharePoint outbox reconciliation.** Validate all 5,614 held events against
   remote ACKs and source authority. Do not dispatch duplicates; no blanket
   status flip. Test one reconciled event workflow in an isolated environment.
6. **Production smoke tests and rollback**. Boot Firestore-only against a
   non-production project/copy first. Test login, admins, separator roster,
   box lookup/upsert/import/delete, picking, launch confirmation and replay,
   reset/idle times, SharePoint holds and outbox retries. Check Firestore
   quota, IAM/rules, account identity and memory. Only then deploy a reviewed
   commit with a maintenance window. Keep Redis read-only rollback snapshot.

## Safe-state invariant

**Do not** point Render at an operational store whose box manifest is absent,
whose revisions disagree with frozen Redis, or whose runtime write paths are
unmigrated. A successful GitHub Actions run is necessary but not sufficient.
Do not bypass fail-closed startup guards to force deployment.
