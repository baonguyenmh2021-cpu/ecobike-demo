import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { encryptNotification } from '../auth/otp-crypto';

@Injectable()
export class StaffFeedbackService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page: number, status: string | null) {
    const result = await this.database.query<{ id: string; feedback_type: string;
      status: string; created_at: Date; due_at: Date; order_code: string | null;
      handled_by: string | null; total_count: number }>(`WITH matches AS (
        SELECT f.id,f.feedback_type,f.status,f.created_at,f.due_at,
          o.code AS order_code,f.handled_by FROM feedbacks f
          LEFT JOIN orders o ON o.id=f.order_id
        WHERE ($1::text IS NULL OR f.status=$1)
      ), total AS (SELECT count(*)::int AS total_count FROM matches),
      page AS (SELECT * FROM matches ORDER BY created_at DESC,id DESC
        LIMIT 20 OFFSET $2)
      SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [status, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      feedback: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, code: `FB${row.id}`, type: row.feedback_type,
        status: row.status, createdAt: row.created_at, dueAt: row.due_at,
        orderCode: row.order_code, handledBy: row.handled_by,
      })) };
  }

  async detail(id: string) {
    const feedback = await this.database.query<{ id: string; feedback_type: string;
      status: string; created_at: Date; due_at: Date; content: string;
      order_code: string | null; handled_by: string | null; resolved_at: Date | null }>(`
      SELECT f.id,f.feedback_type,f.status,f.created_at,f.due_at,f.content,
        o.code AS order_code,f.handled_by,f.resolved_at
      FROM feedbacks f LEFT JOIN orders o ON o.id=f.order_id WHERE f.id=$1`, [id]);
    const row = feedback.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy phản hồi.');
    const messages = await this.database.query<{ id: string; actor_id: string | null;
      message: string; created_at: Date }>(`SELECT id,actor_id,message,created_at
      FROM feedback_messages WHERE feedback_id=$1 ORDER BY id`, [id]);
    return { id: row.id, code: `FB${row.id}`, type: row.feedback_type,
      status: row.status, createdAt: row.created_at, dueAt: row.due_at,
      resolvedAt: row.resolved_at, content: row.content,
      orderCode: row.order_code, handledBy: row.handled_by,
      messages: messages.rows.map((message) => ({ id: message.id,
        actorId: message.actor_id, text: message.message, at: message.created_at })) };
  }

  async assignees() {
    const result = await this.database.query<{ id: string; employee_code: string;
      username: string; department: string | null }>(`SELECT e.id,e.employee_code,
      u.username,e.department FROM employees e JOIN users u ON u.id=e.user_id
      JOIN role_permissions rp ON rp.role_id=u.role_id
      JOIN permissions p ON p.id=rp.permission_id AND p.code='UC49'
      WHERE e.status='ACTIVE' AND u.status='ACTIVE' ORDER BY e.employee_code`);
    return { employees: result.rows.map((row) => ({ id: row.id,
      code: row.employee_code, username: row.username, department: row.department })) };
  }

  async assign(id: string, employeeId: string, actorId: string) {
    return this.transactions.run(async (client) => {
      const feedback = await client.query<{ status: string }>(
        'SELECT status FROM feedbacks WHERE id=$1 FOR UPDATE', [id]);
      if (!feedback.rows[0]) throw new NotFoundException('Không tìm thấy phản hồi.');
      if (feedback.rows[0].status === 'RESOLVED') {
        throw new ConflictException('Phản hồi đã đóng.');
      }
      const employee = await client.query(`SELECT 1 FROM employees e JOIN users u
        ON u.id=e.user_id JOIN role_permissions rp ON rp.role_id=u.role_id
        JOIN permissions p ON p.id=rp.permission_id AND p.code='UC49'
        WHERE e.id=$1 AND e.status='ACTIVE' AND u.status='ACTIVE'`,
      [employeeId]);
      if (!employee.rowCount) throw new BadRequestException('Nhân viên xử lý không hợp lệ.');
      await client.query(`UPDATE feedbacks SET handled_by=$2,status='IN_PROGRESS'
        WHERE id=$1`, [id, employeeId]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'FEEDBACK_ASSIGNED','feedbacks',$2,$3::json)`,
      [actorId, id, JSON.stringify({ employeeId })]);
      return { code: `FB${id}`, status: 'IN_PROGRESS', handledBy: employeeId };
    });
  }

  async message(id: string, actorId: string, text: string) {
    if (text.length < 10) throw new BadRequestException('Vui lòng nhập nội dung xử lý.');
    return this.transactions.run(async (client) => {
      const feedback = await client.query<{ status: string; handled_by: string | null;
        receiver_email: string | null }>(`SELECT f.status,f.handled_by,
        COALESCE(o.receiver_email,c.email,u.email) AS receiver_email
        FROM feedbacks f LEFT JOIN orders o ON o.id=f.order_id
        LEFT JOIN customers c ON c.id=f.customer_id
        LEFT JOIN users u ON u.id=c.user_id WHERE f.id=$1 FOR UPDATE OF f`, [id]);
      const row = feedback.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy phản hồi.');
      if (row.status === 'RESOLVED') throw new ConflictException('Phản hồi đã đóng.');
      if (!row.handled_by) throw new ConflictException('Cần phân công người xử lý.');
      const message = await client.query<{ id: string }>(`INSERT INTO feedback_messages
        (feedback_id,actor_id,message) VALUES ($1,$2,$3) RETURNING id`,
      [id, actorId, text]);
      await client.query(`UPDATE feedbacks SET status='IN_PROGRESS' WHERE id=$1`, [id]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'FEEDBACK_REPLIED','feedbacks',$2)`, [actorId, id]);
      if (row.receiver_email) {
        await client.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
          VALUES ($1,'EMAIL','EcoBike trả lời phản hồi','PENDING',$2,$3)`,
        [row.receiver_email, `feedback-replied:${message.rows[0].id}`,
          encryptNotification(`EcoBike đã phản hồi phiếu FB${id}: ${text}`)]);
      }
      return { code: `FB${id}`, status: 'IN_PROGRESS', messageId: message.rows[0].id };
    });
  }

  async resolve(id: string, actorId: string, outcome: string) {
    if (outcome.length < 10) throw new BadRequestException('Cần ghi kết quả xử lý.');
    return this.transactions.run(async (client) => {
      const feedback = await client.query<{ status: string; handled_by: string | null }>(`
        SELECT status,handled_by FROM feedbacks WHERE id=$1 FOR UPDATE`, [id]);
      const row = feedback.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy phản hồi.');
      if (row.status === 'RESOLVED') return { code: `FB${id}`, status: 'RESOLVED', changed: false };
      if (!row.handled_by) throw new ConflictException('Cần phân công người xử lý.');
      const replies = await client.query<{ count: number }>(`SELECT count(*)::int AS count
        FROM feedback_messages WHERE feedback_id=$1`, [id]);
      if (replies.rows[0].count < 2) {
        throw new ConflictException('Cần phản hồi khách trước khi đóng.');
      }
      await client.query(`INSERT INTO feedback_messages(feedback_id,actor_id,message)
        VALUES ($1,$2,$3)`, [id, actorId, outcome]);
      await client.query(`UPDATE feedbacks SET status='RESOLVED',resolved_at=now()
        WHERE id=$1`, [id]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'FEEDBACK_RESOLVED','feedbacks',$2,$3::json)`,
      [actorId, id, JSON.stringify({ outcome })]);
      return { code: `FB${id}`, status: 'RESOLVED', changed: true };
    });
  }
}
