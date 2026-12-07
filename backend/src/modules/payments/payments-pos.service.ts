import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { CashPostingService } from '../cash/cash-posting.service';

@Injectable()
export class PaymentsPosService {
  constructor(private readonly cashPosting: CashPostingService) {}

  async recordPosPaymentOnClient(
    client: PoolClient,
    params: {
      orderId: string;
      amount: string;
      method: 'CASH' | 'BANK_TRANSFER';
      bankReference: string | null;
      operationKey: string;
      actorUserId: string;
    },
  ) {
    let ref: string | null = null;
    if (params.method === 'BANK_TRANSFER') {
      const normalized = params.bankReference?.trim().toUpperCase() ?? '';
      if (!/^[A-Z0-9/_-]{6,80}$/.test(normalized)) {
        throw new BadRequestException('Chuyển khoản tại quầy cần mã tham chiếu ngân hàng hợp lệ (6-80 ký tự).');
      }
      ref = normalized;
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `payment-bank-reference:${ref}`,
      ]);
      const duplicate = await client.query('SELECT 1 FROM payments WHERE gateway_txn_id = $1', [ref]);
      if (duplicate.rowCount) {
        throw new ConflictException('Mã giao dịch ngân hàng đã được ghi nhận.');
      }
    }

    const paymentRes = await client.query<{ id: string }>(
      `INSERT INTO payments(
         order_id, method, amount, status, gateway_txn_id,
         idempotency_key, paid_at, reconciled_at
       ) VALUES ($1, $2, $3, 'SUCCESS', $4, $5, now(), now())
       RETURNING id::text AS id`,
      [params.orderId, params.method, params.amount, ref, params.operationKey],
    );
    const paymentId = paymentRes.rows[0].id;
    const cashAccount = params.method === 'CASH' ? 'CASH' : 'BANK';
    const cash = await this.cashPosting.postPaymentInOnClient(client, {
      paymentId,
      amount: params.amount,
      cashAccount,
      actorUserId: params.actorUserId,
    });
    return { paymentId, cashTransactionId: cash.cashTransactionId, cashAccount, bankReference: ref };
  }
}
