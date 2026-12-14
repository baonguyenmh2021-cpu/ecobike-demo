import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { SmtpMailService } from './smtp-mail.service';
import { notificationText } from '../auth/otp-crypto';

interface PendingEmail {
  id: string;
  recipient: string | null;
  title: string | null;
  body: string | null;
  attempts: number;
}

@Injectable()
export class NotificationDeliveryService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopping = false;
  private active: Promise<void> | null = null;

  constructor(private readonly database: DatabaseService,
    private readonly smtp: SmtpMailService) {}

  onApplicationBootstrap(): void {
    if (process.env.NOTIFICATION_WORKER_ENABLED !== 'true') return;
    if (!this.smtp.configured()) throw new Error('Email delivery configuration is required for notification worker');
    this.schedule(0);
  }

  private schedule(delay: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.active = this.drain().finally(() => { this.active = null; });
    }, delay);
    this.timer.unref();
  }

  private async drain(): Promise<void> {
    try {
      for (let i = 0; i < 10 && !this.stopping; i += 1) {
        if (!await this.processOne()) break;
      }
    } catch {
      this.logger.error('Notification delivery cycle failed');
    } finally {
      this.schedule(10_000);
    }
  }

  async processOne(eventKey: string | null = null): Promise<boolean> {
    const client = await this.database.acquireClient();
    let discard = false;
    try {
      await client.query('BEGIN');
      const selected = await client.query<PendingEmail>(`
        SELECT id,recipient,title,body,attempts FROM notifications
        WHERE channel='EMAIL' AND status IN ('PENDING','RETRY')
          AND (next_retry_at IS NULL OR next_retry_at<=now())
          AND ($1::text IS NULL OR event_key=$1)
        ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
      `, [eventKey]);
      const email = selected.rows[0];
      if (!email) {
        await client.query('COMMIT');
        return false;
      }
      try {
        await this.smtp.send({ to: email.recipient ?? '',
          subject: email.title ?? '', text: notificationText(email.body ?? '') }, email.id);
        await client.query(`
          UPDATE notifications SET status='SENT',sent_at=now(),attempts=attempts+1,
            last_error=NULL,next_retry_at=NULL WHERE id=$1
        `, [email.id]);
      } catch {
        const attempts = email.attempts + 1;
        await client.query(`
          UPDATE notifications SET status=$2::varchar,attempts=$3,last_error='DELIVERY_FAILED',
            next_retry_at=CASE WHEN $2::varchar='RETRY' THEN now()+($4::int*interval '1 minute')
              ELSE NULL END WHERE id=$1
        `, [email.id, attempts < 5 ? 'RETRY' : 'FAILED', attempts,
          Math.min(2 ** Math.min(email.attempts, 6), 60)]);
        this.logger.warn('Email delivery failed; retry state recorded');
      }
      await client.query('COMMIT');
      return true;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
      throw error;
    } finally {
      client.release(discard);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    await this.active;
  }
}
