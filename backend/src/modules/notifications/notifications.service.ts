import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

@Injectable()
export class NotificationsService {
  async enqueueStaffInvitationOnClient(c:PoolClient,userId:string,recipient:string,encryptedBody:string,eventKey:string){
    if(!encryptedBody.startsWith('enc:v1:'))throw new Error('Staff invitation must be encrypted');
    return(await c.query(`INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
      VALUES($1,$2,'EMAIL','Thông tin đăng nhập nhân sự EcoBike','PENDING',$3,$4) RETURNING id::text AS id`,[userId,recipient,eventKey,encryptedBody])).rows[0].id as string;
  }
  async staffInvitationStatusOnClient(c:PoolClient,id:string,userId:string){
    return(await c.query(`SELECT n.id::text AS id,n.status,n.sent_at AS "sentAt",n.attempts FROM notifications n
      WHERE n.id=$1 AND n.user_id=$2 AND n.channel='EMAIL' AND n.event_key LIKE 'staff-onboarding:%'`,[id,userId])).rows[0]??null;
  }
  async enqueuePasswordChanged(client: PoolClient, userId: string,
    recipient: string): Promise<void> {
    await client.query(`
      INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
      VALUES ($1,$2,'EMAIL',$3,'PENDING',$4,$5)
    `, [userId, recipient, 'Mật khẩu EcoBike đã thay đổi',
      `password-changed:${randomUUID()}`,
      'Mật khẩu tài khoản EcoBike của bạn đã được cập nhật.']);
  }
}
