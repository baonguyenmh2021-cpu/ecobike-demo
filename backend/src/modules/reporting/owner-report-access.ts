import { ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';

/**
 * Owner-only reports (UC54, UC59) require the actual concrete OWNER role in
 * addition to the effective permission checked by the caller. A delegated
 * permission grant alone never exposes Owner KPIs, COGS or profit.
 */
export async function requireActiveOwnerOnClient(
  client: PoolClient,
  actor: string,
  message: string,
): Promise<void> {
  const owner = await client.query<{ id: string }>(
    `SELECT u.id::text AS id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN employees e ON e.user_id = u.id
     WHERE u.id = $1
       AND u.status = 'ACTIVE'
       AND NOT u.must_change_password
       AND r.code = 'OWNER'
       AND NOT r.is_abstract
       AND e.status = 'ACTIVE'`,
    [actor],
  );
  if (!owner.rowCount) {
    throw new ForbiddenException(message);
  }
}

/**
 * Expense confirmation and monthly closure writes require an active concrete
 * ACCOUNTANT user with an active employee profile in addition to UC41.
 */
export async function requireActiveAccountantOnClient(
  client: PoolClient,
  actor: string,
  message: string,
): Promise<void> {
  const accountant = await client.query<{ id: string }>(
    `SELECT u.id::text AS id
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN employees e ON e.user_id = u.id
     WHERE u.id = $1
       AND u.status = 'ACTIVE'
       AND NOT u.must_change_password
       AND r.code = 'ACCOUNTANT'
       AND NOT r.is_abstract
       AND e.status = 'ACTIVE'`,
    [actor],
  );
  if (!accountant.rowCount) {
    throw new ForbiddenException(message);
  }
}
