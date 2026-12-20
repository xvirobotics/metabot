import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeTmpDir, openDb } from './helpers.js';
import { WebTokenStore } from '../src/web/web-token-store.js';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('WebTokenStore', () => {
  it('encrypts revealable tokens at rest and clears secrets on revoke', () => {
    const dir = makeTmpDir('web-token-store');
    dirs.push(dir);
    const db = openDb(dir);
    const keyPath = path.join(dir, 'web-token-master.key');
    const token = 'mt_test_1234567890abcdef';
    const store = new WebTokenStore(db, keyPath);
    store.record({ credentialId: 'cred-1', email: 'user@x.com', token, note: 'laptop', createdAt: 123 });

    const raw = db
      .prepare('SELECT token_mask, token_cipher, display_note FROM web_token_secrets WHERE credential_id = ?')
      .get('cred-1') as { token_mask: string; token_cipher: string; display_note: string };
    expect(raw.token_mask).toBe('mt_test_…cdef');
    expect(raw.display_note).toBe('laptop');
    expect(raw.token_cipher).not.toContain(token);
    expect(fs.statSync(keyPath).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(raw)).not.toContain(token);

    const restarted = new WebTokenStore(db, keyPath);
    expect(restarted.reveal('user@x.com', 'cred-1')).toBe(token);
    expect(restarted.reveal('other@x.com', 'cred-1')).toBeNull();
    expect(restarted.list('user@x.com')).toEqual([
      {
        credentialId: 'cred-1',
        email: 'user@x.com',
        maskedToken: 'mt_test_…cdef',
        note: 'laptop',
        createdAt: 123,
        hasSecret: true,
      },
    ]);

    restarted.clearSecret('user@x.com', 'cred-1');
    expect(restarted.reveal('user@x.com', 'cred-1')).toBeNull();
    expect(restarted.list('user@x.com')[0].hasSecret).toBe(false);
    db.close();
  });
});
