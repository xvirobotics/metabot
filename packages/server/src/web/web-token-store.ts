import type Database from 'better-sqlite3';
import { SecretBox } from './secret-box.js';

export interface WebTokenRecord {
  credentialId: string;
  email: string;
  maskedToken: string;
  note: string;
  createdAt: number;
  hasSecret: boolean;
}

interface WebTokenRow {
  credential_id: string;
  email: string;
  token_mask: string;
  token_cipher: string | null;
  display_note: string;
  created_at: number;
}

export function maskWebToken(token: string): string {
  return `${token.slice(0, 8)}…${token.slice(-4)}`;
}

export class WebTokenStore {
  private readonly secretBox: SecretBox;

  constructor(
    private readonly db: Database.Database,
    keyPath: string,
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS web_token_secrets (
        credential_id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        token_mask TEXT NOT NULL,
        token_cipher TEXT,
        display_note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_web_token_secrets_email
        ON web_token_secrets(email, created_at DESC);
    `);
    this.secretBox = new SecretBox(keyPath);
  }

  record(input: { credentialId: string; email: string; token: string; note: string; createdAt: number }): void {
    this.db
      .prepare(
        `INSERT INTO web_token_secrets
          (credential_id, email, token_mask, token_cipher, display_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.credentialId,
        input.email,
        maskWebToken(input.token),
        this.secretBox.encrypt(input.token),
        input.note,
        input.createdAt,
      );
  }

  list(email: string): WebTokenRecord[] {
    const rows = this.db
      .prepare(
        `SELECT credential_id, email, token_mask, token_cipher, display_note, created_at
         FROM web_token_secrets WHERE email = ? ORDER BY created_at DESC`,
      )
      .all(email) as WebTokenRow[];
    return rows.map((row) => ({
      credentialId: row.credential_id,
      email: row.email,
      maskedToken: row.token_mask,
      note: row.display_note,
      createdAt: row.created_at,
      hasSecret: row.token_cipher !== null,
    }));
  }

  reveal(email: string, credentialId: string): string | null {
    const row = this.db
      .prepare('SELECT token_cipher FROM web_token_secrets WHERE email = ? AND credential_id = ?')
      .get(email, credentialId) as { token_cipher: string | null } | undefined;
    if (!row?.token_cipher) return null;
    const token = this.secretBox.decrypt(row.token_cipher);
    if (typeof token !== 'string') throw new Error('Invalid encrypted web token');
    return token;
  }

  clearSecret(email: string, credentialId: string): void {
    this.db
      .prepare('UPDATE web_token_secrets SET token_cipher = NULL WHERE email = ? AND credential_id = ?')
      .run(email, credentialId);
  }
}
