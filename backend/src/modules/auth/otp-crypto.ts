import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes,
  timingSafeEqual } from 'node:crypto';

function secret(): Buffer {
  const value = process.env.OTP_SECRET;
  if (!value || value.length < 32) throw new Error('OTP_SECRET must contain at least 32 characters');
  return createHash('sha256').update(value).digest();
}

export function otpHash(challengeId: string, userId: string, code: string,
  purpose: 'VERIFY_ACCOUNT' | 'RESET_PASSWORD' | 'VERIFY_CONTACT' | 'ORDER_TRACKING' | 'WARRANTY_LOOKUP' = 'VERIFY_ACCOUNT'): string {
  return createHmac('sha256', secret())
    .update(`${purpose}:${challengeId}:${userId}:${code}`).digest('hex');
}

export function otpMatches(challengeId: string, userId: string,
  code: string, expected: string,
  purpose: 'VERIFY_ACCOUNT' | 'RESET_PASSWORD' | 'VERIFY_CONTACT' | 'ORDER_TRACKING' | 'WARRANTY_LOOKUP' = 'VERIFY_ACCOUNT'): boolean {
  const actual = Buffer.from(otpHash(challengeId, userId, code, purpose), 'hex');
  const stored = Buffer.from(expected, 'hex');
  return stored.length === actual.length && timingSafeEqual(actual, stored);
}

export function encryptNotification(text: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret(), nonce);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `enc:v1:${Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')}`;
}

export function notificationText(body: string): string {
  if (!body.startsWith('enc:')) return body;
  if (!body.startsWith('enc:v1:')) throw new Error('Unsupported notification encryption');
  const packed = Buffer.from(body.slice(7), 'base64url');
  if (packed.length < 29) throw new Error('Invalid encrypted notification');
  const decipher = createDecipheriv('aes-256-gcm', secret(), packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
}
