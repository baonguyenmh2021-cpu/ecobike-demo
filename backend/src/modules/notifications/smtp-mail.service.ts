import { Injectable, OnModuleDestroy } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface OutgoingMail { to: string; subject: string; text: string }

@Injectable()
export class SmtpMailService implements OnModuleDestroy {
  private transport: Transporter | null = null;

  configured(): boolean {
    return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM &&
      process.env.SMTP_USER && process.env.SMTP_PASSWORD);
  }

  private getTransport(): Transporter {
    if (this.transport) return this.transport;
    if (!this.configured()) throw new Error('SMTP configuration is incomplete');
    const port = Number(process.env.SMTP_PORT ?? 587);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid SMTP_PORT');
    }
    const secure = port === 465;
    this.transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      requireTLS: !secure,
      pool: true,
      maxConnections: 2,
      maxRecipients: 1,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      disableFileAccess: true,
      disableUrlAccess: true,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    });
    return this.transport;
  }

  async send(message: OutgoingMail): Promise<void> {
    if (!message.to || !message.subject || !message.text) {
      throw new Error('Notification is missing required email fields');
    }
    const result = await this.getTransport().sendMail({
      from: process.env.SMTP_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
    if (!result.accepted?.some((address) =>
      String(address).toLowerCase() === message.to.toLowerCase())) {
      throw new Error('SMTP did not accept the recipient');
    }
  }

  onModuleDestroy(): void { this.transport?.close(); }
}
