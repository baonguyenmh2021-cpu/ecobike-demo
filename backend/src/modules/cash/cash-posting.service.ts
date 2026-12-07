import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

@Injectable()
export class CashPostingService {
  async postPaymentInOnClient(
    client: PoolClient,
    params: {
      paymentId: string;
      amount: string;
      cashAccount: 'CASH' | 'BANK';
      actorUserId: string;
    },
  ) {
    const res = await client.query<{ id: string }>(
      `INSERT INTO cash_transactions(
         txn_type, amount, txn_date, cash_account, source_type, source_id,
         operation_key, status, created_by
       ) VALUES ('IN', $1, now(), $2, 'PAYMENT', $3, $4, 'POSTED', $5)
       RETURNING id::text AS id`,
      [
        params.amount,
        params.cashAccount,
        params.paymentId,
        `payment:${params.paymentId}:in`,
        params.actorUserId,
      ],
    );
    return { cashTransactionId: res.rows[0].id };
  }
}
