import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

@Injectable()
export class NotificationsService {
  async enqueuePasswordChanged(client: PoolClient, userId: string,
    recipient: string): Promise<void> {
    await client.query(`
      INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
      VALUES ($1,$2,'EMAIL','Mật khẩu EcoBike đã thay đổi','PENDING',$3,
        'Mật khẩu tài khoản EcoBike của bạn đã được cập nhật.')
    `, [userId, recipient, `password-changed:${randomUUID()}`]);
  }
}
