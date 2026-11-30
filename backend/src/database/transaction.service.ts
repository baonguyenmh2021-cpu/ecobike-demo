import {
    Injectable,
    Logger,
} from '@nestjs/common';

import type { PoolClient } from 'pg';

import { DatabaseService } from './database.service';

export class TransactionCommitUnknownError extends Error {
    constructor(cause: unknown) {
        super(
            'Transaction commit outcome is unknown',
            { cause },
        );

        this.name = 'TransactionCommitUnknownError';
    }
}

@Injectable()
export class TransactionService {
    private readonly logger = new Logger(
        TransactionService.name,
    );

    constructor(
        private readonly database: DatabaseService,
    ) { }

    async run<T>(
        work: (client: PoolClient) => Promise<T>,
    ): Promise<T> {
        const client = await this.database.acquireClient();

        let discardClient = false;

        try {
            // 1. Begin transaction
            try {
                await client.query('BEGIN');
            } catch (error) {
                discardClient = true;
                throw error;
            }

            let result: T;

            // 2. Execute business operations
            try {
                result = await work(client);
            } catch (error) {
                // 3. Rollback if business operations fail
                try {
                    await client.query('ROLLBACK');
                } catch {
                    discardClient = true;

                    this.logger.error(
                        'Transaction rollback failed',
                    );
                }

                throw error;
            }

            // 4. Commit transaction
            let command: string;

            try {
                const commitResult = await client.query('COMMIT');
                command = commitResult.command;
            } catch (error) {
                discardClient = true;

                this.logger.error(
                    'Transaction commit outcome is unknown',
                );

                throw new TransactionCommitUnknownError(error);
            }

            if (command !== 'COMMIT') {
                throw new Error(
                    'Transaction was not committed',
                );
            }

            return result;
        } finally {
            // 5. Release or discard connection
            client.release(discardClient);
        }
    }
}