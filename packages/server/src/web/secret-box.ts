import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export class SecretBox {
  private readonly key: Buffer;

  constructor(keyPath: string) {
    fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
    let key: Buffer;
    try {
      key = fs.readFileSync(keyPath);
    } catch {
      key = crypto.randomBytes(32);
      fs.writeFileSync(keyPath, key, { mode: 0o600 });
    }
    if (key.length !== 32) throw new Error(`Invalid secret key: ${keyPath}`);
    this.key = key;
  }

  encrypt(value: unknown): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString('base64');
  }

  decrypt(payload: string): unknown {
    const raw = Buffer.from(payload, 'base64');
    if (raw.length < 29) throw new Error('Invalid encrypted payload');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return JSON.parse(plain);
  }
}
