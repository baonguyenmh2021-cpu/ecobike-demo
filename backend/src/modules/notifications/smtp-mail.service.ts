import { Injectable, OnModuleDestroy } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { createHmac, randomUUID } from 'node:crypto';

export interface OutgoingMail { to: string; subject: string; text: string }

@Injectable()
export class SmtpMailService implements OnModuleDestroy {
  private transport: Transporter | null = null;

  configured(): boolean {
    if (process.env.MAIL_TRANSPORT === 'apps-script') {
      try { this.relaySettings(); return true; } catch { return false; }
    }
    if (process.env.MAIL_TRANSPORT && process.env.MAIL_TRANSPORT !== 'smtp') return false;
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

  private relaySettings() {
    const endpoint = new URL(process.env.EMAIL_RELAY_URL ?? '');
    const secret = process.env.EMAIL_RELAY_SECRET ?? '';
    const namespace = process.env.EMAIL_RELAY_NAMESPACE ?? '';
    if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'script.google.com' ||
        endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname) ||
        secret.length < 32 || !/^[a-z0-9_-]{3,64}$/.test(namespace)) {
      throw new Error('Email relay configuration is incomplete');
    }
    return {endpoint: endpoint.href, secret, namespace};
  }

  private async sendRelay(message: OutgoingMail, deliveryId?: string) {
    const {endpoint, secret, namespace} = this.relaySettings();
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(message.to) ||
        message.to.length > 254 || /[\r\n]/.test(message.subject) ||
        message.subject.length > 200 || message.text.length > 40000) {
      throw new Error('Email relay message is invalid');
    }
    const id = deliveryId ?? randomUUID();
    const payload = JSON.stringify({namespace, id, timestamp: Date.now(), ...message});
    const signature = createHmac('sha256', secret).update(payload).digest('base64url');
    const signal = AbortSignal.timeout(15000);
    let response = await fetch(endpoint, {method: 'POST', redirect: 'manual', signal,
      headers: {'Content-Type':'application/json', Accept:'application/json'},
      body: JSON.stringify({payload, signature})});
    // ContentService redirects only the response to Google's content host.
    // Never forward the signed email payload to a redirect destination.
    if ([301,302,303].includes(response.status)) {
      const next = new URL(response.headers.get('location') ?? '');
      if (next.protocol !== 'https:' || next.hostname !== 'script.googleusercontent.com' ||
          next.username || next.password) throw new Error('Email relay redirect was refused');
      response = await fetch(next.href, {method:'GET',redirect:'error',signal,
        headers:{Accept:'application/json'}});
    }
    if (!response.ok) throw new Error('Email relay did not accept delivery');
    const result = await response.json() as {accepted?:boolean;namespace?:string;id?:string};
    if (result.accepted !== true || result.namespace !== namespace || result.id !== id) {
      throw new Error('Email relay did not acknowledge this delivery');
    }
  }

  async send(message: OutgoingMail, deliveryId?: string): Promise<void> {
    if (!message.to || !message.subject || !message.text) {
      throw new Error('Notification is missing required email fields');
    }
    if (process.env.MAIL_TRANSPORT === 'apps-script') return this.sendRelay(message, deliveryId);
    if (process.env.MAIL_TRANSPORT && process.env.MAIL_TRANSPORT !== 'smtp') {
      throw new Error('Unknown email transport');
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
