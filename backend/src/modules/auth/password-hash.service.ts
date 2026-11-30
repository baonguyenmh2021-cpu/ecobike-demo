import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

@Injectable()
export class PasswordHashService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await scrypt(password, salt);
    return ['scrypt', 'v1', OPTIONS.N, OPTIONS.r, OPTIONS.p,
      salt.toString('base64url'), key.toString('base64url')].join('$');
  }

  async verify(password: string, envelope: string): Promise<boolean> {
    const parts = envelope.split('$');
    if (parts.length !== 7 || parts.slice(0, 5).join('$') !== 'scrypt$v1$32768$8$3') {
      return false;
    }
    const salt = Buffer.from(parts[5], 'base64url');
    const expected = Buffer.from(parts[6], 'base64url');
    if (salt.length !== 16 || expected.length !== 32) {
      return false;
    }
    const actual = await scrypt(password, salt);
    return timingSafeEqual(actual, expected);
  }

  async burn(password: string): Promise<void> {
    await scrypt(password, Buffer.alloc(16));
  }
}
