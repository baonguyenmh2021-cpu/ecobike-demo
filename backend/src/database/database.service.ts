import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';

import { Pool } from 'pg';

import type {
  PoolClient,
  QueryResult,
  QueryResultRow,
} from 'pg';

import databaseConfig from '../config/database.config';

const SAFE_ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,40}$/;

/** Extract an uppercase error or SQLSTATE code safe for structured logs. */
function extractSafeErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return null;
  }

  const code = (error as { code?: unknown }).code;

  if (typeof code !== 'string') {
    return null;
  }

  return SAFE_ERROR_CODE_PATTERN.test(code) ? code : null;
}

@Injectable()
export class DatabaseService
  implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(
    DatabaseService.name,
  );

  private readonly pool: Pool;

  constructor(
    @Inject(databaseConfig.KEY)
    config: ConfigType<typeof databaseConfig>,
  ) {
    this.pool = new Pool(config);

    this.pool.on('error', (error: unknown) => {
      const code = extractSafeErrorCode(error);
      this.logger.error(
        code
          ? `Unexpected PostgreSQL pool error (code=${code})`
          : 'Unexpected PostgreSQL pool error',
      );
    });
  }

  async onModuleInit(): Promise<void> {
    await this.pool.query('SELECT 1');

    this.logger.log(
      'PostgreSQL connected successfully',
    );
  }

  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(sql, params);
  }

  /**
   * Check out a pool client with an active socket error listener so
   * connection resets between queries reject/discard instead of crashing Node.
   */
  async acquireClient(): Promise<PoolClient> {
    const client = await this.pool.connect();
    let checkoutError: Error | boolean | null = null;
    let released = false;

    const onClientError = (error: unknown) => {
      checkoutError = error instanceof Error ? error : true;
      const code = extractSafeErrorCode(error);
      this.logger.error(
        code
          ? `Unexpected PostgreSQL client error (code=${code})`
          : 'Unexpected PostgreSQL client error',
      );
    };

    client.on('error', onClientError);

    const originalRelease = client.release.bind(client);

    client.release = (releaseError?: Error | boolean) => {
      const effectiveRelease =
        releaseError !== undefined && releaseError !== false
          ? releaseError
          : (checkoutError ?? releaseError);

      if (released) {
        originalRelease(effectiveRelease);
        return;
      }

      released = true;

      try {
        originalRelease(effectiveRelease);
      } finally {
        client.removeListener('error', onClientError);
      }
    };

    return client;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}