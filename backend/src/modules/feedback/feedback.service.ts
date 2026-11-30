import { BadRequestException, ForbiddenException, Injectable,
  ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { encryptNotification } from '../auth/otp-crypto';
import { OrderTrackingService } from '../orders/order-tracking.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Injectable()
export class FeedbackService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService,
    private readonly tracking: OrderTrackingService,
    private readonly sessions: SessionService) {}

  async detail(id: string, cookie: string | undefined) {
    const feedback = await this.database.query<{ status: string;
      feedback_type: string; created_at: Date; due_at: Date;
      resolved_at: Date | null; order_code: string | null }>(`
      SELECT f.status,f.feedback_type,f.created_at,f.due_at,f.resolved_at,
        o.code AS order_code FROM feedbacks f LEFT JOIN orders o ON o.id=f.order_id
      WHERE f.id=$1`, [id]);
    const row = feedback.rows[0];
    if (!row?.order_code) throw new ForbiddenException('Không thể truy cập phản hồi.');
    await this.tracking.detail(row.order_code, cookie);
    const messages = await this.database.query<{ message: string; created_at: Date }>(`
      SELECT message,created_at FROM feedback_messages WHERE feedback_id=$1
      ORDER BY id`, [id]);
    return { code: `FB${id}`, orderCode: row.order_code, type: row.feedback_type,
      status: row.status, createdAt: row.created_at, dueAt: row.due_at,
      resolvedAt: row.resolved_at, messages: messages.rows.map((message) => ({
        text: message.message, at: message.created_at })) };
  }

  async create(input: CreateFeedbackDto, cookie: string | undefined,
    csrf: string | undefined) {
    const content = input.content.trim();
    if (content.length < 10) throw new BadRequestException('Vui lòng mô tả phản hồi.');
    await this.tracking.detail(input.orderCode, cookie);
    this.tracking.requireFeedbackToken(input.orderCode, cookie, csrf);
    const token = this.sessions.tokenFromCookie(cookie);
    let userId: string | null = null;
    if (token) {
      try { userId = (await this.sessions.me(token)).user.id; }
      catch { userId = null; }
    }
    return this.transactions.run(async (client) => {
      const setting = await client.query<{ setting_value: string }>(`
        SELECT setting_value FROM system_settings WHERE setting_key='FEEDBACK_SLA_HOURS'`);
      const hours = Number(setting.rows[0]?.setting_value);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) {
        throw new ServiceUnavailableException('Chưa có thời hạn xử lý phản hồi hợp lệ.');
      }
      const order = await client.query<{ id: string; customer_id: string | null;
        receiver_email: string | null; actor_id: string | null }>(`
        SELECT o.id,o.customer_id,COALESCE(o.receiver_email,c.email,u.email)
          AS receiver_email,c.user_id AS actor_id
        FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
        LEFT JOIN users u ON u.id=c.user_id
        WHERE o.code=$1 FOR SHARE OF o`, [input.orderCode]);
      const row = order.rows[0];
      if (!row) throw new BadRequestException('Đơn không còn tồn tại.');
      const actorId = row.actor_id === userId ? userId : null;
      const feedback = await client.query<{ id: string; due_at: Date }>(`
        INSERT INTO feedbacks(customer_id,order_id,feedback_type,status,due_at,content,priority)
        VALUES ($1,$2,$3,'OPEN',now()+($4::int*interval '1 hour'),$5,'NORMAL')
        RETURNING id,due_at`, [row.customer_id, row.id, input.type, hours, content]);
      const id = feedback.rows[0].id;
      await client.query(`INSERT INTO feedback_messages(feedback_id,actor_id,message)
        VALUES ($1,$2,$3)`, [id, actorId, content]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'FEEDBACK_CREATED','feedbacks',$2,$3::json)`, [actorId, id,
        JSON.stringify({ orderId: row.id, type: input.type })]);
      if (row.receiver_email) {
        await client.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
          VALUES ($1,'EMAIL','EcoBike đã tiếp nhận phản hồi','PENDING',$2,$3)`,
        [row.receiver_email, `feedback-created:${id}`,
          encryptNotification(`EcoBike đã tiếp nhận phản hồi FB${id} cho đơn ${input.orderCode}.`)]);
      }
      return { code: `FB${id}`, status: 'OPEN', dueAt: feedback.rows[0].due_at };
    });
  }
}
