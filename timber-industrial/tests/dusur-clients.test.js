import { describe, it, expect } from 'vitest';
import CryptoJS from 'crypto-js';
import {
  decryptClientPayload,
  extractCiphertext,
  fetchClientRecord,
  clientFilePath,
  ClientLinkError,
} from '../src/services/dusur-clients.js';
import { validateRepoConfig } from '../src/config/repo-sync.js';
import { fakeGitHub } from './helpers/fake-github.js';

const SECRET = 'client-secret-7731';
const config = validateRepoConfig({ owner: 'acme', repo: 'dusur', branch: 'main', path: 'x.json' }).value;
const clientPayload = { id: 'DS-CL-1234', name: 'Layla Hassan', phone: '01000000000', project: 'Kitchen 3.2 m' };

// Ciphertext in the same form CryptoJS produces by default (passphrase mode, "Salted__" header).
const ciphertext = CryptoJS.AES.encrypt(JSON.stringify(clientPayload), SECRET).toString();

describe('clientFilePath', () => {
  it('builds the path inside the clients folder', () => {
    expect(clientFilePath('data/clients', 'DS-CL-1234')).toBe('data/clients/DS-CL-1234.json');
  });

  it.each(['../secrets', 'DS/CL', 'a', 'x'.repeat(65), 'DS CL'])('rejects unsafe client id %j', (id) => {
    expect(() => clientFilePath('data/clients', id)).toThrowError(expect.objectContaining({ code: 'INVALID_ID' }));
  });
});

describe('decryptClientPayload', () => {
  it('decrypts CryptoJS AES output back to the original object', () => {
    expect(decryptClientPayload(ciphertext, SECRET)).toEqual(clientPayload);
  });

  it('reports a wrong key without returning garbage', () => {
    expect(() => decryptClientPayload(ciphertext, 'wrong-key')).toThrowError(
      expect.objectContaining({ code: 'DECRYPT_FAILED' }),
    );
  });

  it('rejects an empty file', () => {
    expect(() => decryptClientPayload('   ', SECRET)).toThrowError(expect.objectContaining({ code: 'EMPTY_FILE' }));
  });

  it('rejects decrypted data that is not a JSON object', () => {
    const arrayCipher = CryptoJS.AES.encrypt(JSON.stringify([1, 2]), SECRET).toString();
    expect(() => decryptClientPayload(arrayCipher, SECRET)).toThrowError(expect.objectContaining({ code: 'INVALID_PAYLOAD' }));
  });
});

describe('extractCiphertext', () => {
  it('accepts a bare ciphertext file', () => {
    expect(extractCiphertext(`${ciphertext}\n`)).toBe(ciphertext);
  });

  it('accepts a JSON wrapper with a known field name', () => {
    expect(extractCiphertext(JSON.stringify({ data: ciphertext }))).toBe(ciphertext);
  });

  it('refuses an unknown JSON layout instead of guessing', () => {
    expect(() => extractCiphertext(JSON.stringify({ unexpected: ciphertext }))).toThrowError(
      expect.objectContaining({ code: 'UNKNOWN_LAYOUT' }),
    );
  });
});

describe('fetchClientRecord', () => {
  it('fetches the client file from the configured folder and decrypts it', async () => {
    const gh = fakeGitHub({ files: { 'data/clients/DS-CL-1234.json': { text: ciphertext, sha: 'c1' } } });
    const record = await fetchClientRecord({
      config,
      token: 'token',
      clientId: 'DS-CL-1234',
      secretKey: SECRET,
      fetchImpl: gh.fetchImpl,
      now: new Date('2026-11-21T09:00:00Z'),
    });
    expect(record.payload).toEqual(clientPayload);
    expect(record.path).toBe('data/clients/DS-CL-1234.json');
    expect(record.fetchedAt).toBe('2026-11-21T09:00:00.000Z');
  });

  it('reports a missing client', async () => {
    const gh = fakeGitHub();
    await expect(
      fetchClientRecord({ config, token: 'token', clientId: 'DS-CL-9999', secretKey: SECRET, fetchImpl: gh.fetchImpl }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('requires a secret key before contacting GitHub', async () => {
    const gh = fakeGitHub();
    await expect(
      fetchClientRecord({ config, token: 'token', clientId: 'DS-CL-1234', secretKey: '', fetchImpl: gh.fetchImpl }),
    ).rejects.toBeInstanceOf(ClientLinkError);
    expect(gh.calls).toHaveLength(0);
  });

  it('does not keep the secret key in the returned record', async () => {
    const gh = fakeGitHub({ files: { 'data/clients/DS-CL-1234.json': { text: ciphertext, sha: 'c1' } } });
    const record = await fetchClientRecord({
      config,
      token: 'token',
      clientId: 'DS-CL-1234',
      secretKey: SECRET,
      fetchImpl: gh.fetchImpl,
    });
    expect(JSON.stringify(record)).not.toContain(SECRET);
  });
});
