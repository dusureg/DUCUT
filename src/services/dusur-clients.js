import CryptoJS from 'crypto-js';
import { createGitHubClient } from './github-api.js';
import { CLIENT_ID_PATTERN } from '../config/repo-sync.js';

/**
 * Reads Dusur portal client files from the repository.
 *
 * The portal encrypts each client file with CryptoJS AES (passphrase mode, AES-256)
 * under the client's secret key. This module decrypts that format. Only the
 * CryptoJS round trip is tested here; the portal's real file layout still needs
 * checking against a sample file, so unrecognised layouts fail with a clear message.
 */
export class ClientLinkError extends Error {
  constructor(message, code = 'CLIENT_LINK_ERROR') {
    super(message);
    this.name = 'ClientLinkError';
    this.code = code;
  }
}

/** Field names the layout reader accepts when the file is a JSON wrapper around the ciphertext. */
const CIPHERTEXT_FIELDS = Object.freeze(['data', 'ciphertext', 'encrypted', 'payload', 'content']);

export function clientFilePath(clientsFolder, clientId) {
  if (!CLIENT_ID_PATTERN.test(clientId)) {
    throw new ClientLinkError('Client ID may only contain letters, digits and dashes (3 to 64 characters).', 'INVALID_ID');
  }
  return `${clientsFolder}/${clientId}.json`;
}

export function extractCiphertext(fileText) {
  const trimmed = fileText.trim();
  if (!trimmed.startsWith('{')) {
    return trimmed;
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new ClientLinkError('The client file is not valid JSON.', 'INVALID_FILE');
  }
  for (const field of CIPHERTEXT_FIELDS) {
    if (typeof parsed[field] === 'string') return parsed[field];
  }
  throw new ClientLinkError(
    'The client file layout is not recognised. Share one sample file so the reader can be updated.',
    'UNKNOWN_LAYOUT',
  );
}

/** Decrypts CryptoJS AES ciphertext and parses the JSON payload. A wrong key is reported as such. */
export function decryptClientPayload(ciphertext, secretKey) {
  if (typeof ciphertext !== 'string' || ciphertext.trim() === '') {
    throw new ClientLinkError('The client file is empty.', 'EMPTY_FILE');
  }
  let plaintext = '';
  try {
    plaintext = CryptoJS.AES.decrypt(ciphertext.trim(), secretKey).toString(CryptoJS.enc.Utf8);
  } catch {
    plaintext = '';
  }
  if (!plaintext) {
    throw new ClientLinkError('Wrong secret key, or the client file is damaged.', 'DECRYPT_FAILED');
  }
  let payload;
  try {
    payload = JSON.parse(plaintext);
  } catch {
    throw new ClientLinkError('Decrypted client data is not valid JSON.', 'INVALID_JSON');
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ClientLinkError('Decrypted client data is not an object.', 'INVALID_PAYLOAD');
  }
  return payload;
}

/**
 * Fetches and decrypts one client. The secret key is used in memory only and is not stored.
 * @returns {Promise<{ clientId: string, path: string, payload: object, fetchedAt: string }>}
 */
export async function fetchClientRecord({ config, token, clientId, secretKey, fetchImpl, now = new Date() }) {
  const id = String(clientId ?? '').trim();
  if (!secretKey) {
    throw new ClientLinkError('Enter the client secret key.', 'NO_KEY');
  }
  const path = clientFilePath(config.clientsFolder, id);
  const client = createGitHubClient({ token, fetchImpl });
  const file = await client.getFile({ owner: config.owner, repo: config.repo, path, branch: config.branch });
  if (!file.exists) {
    throw new ClientLinkError(`No client file "${id}" in ${config.clientsFolder}.`, 'NOT_FOUND');
  }
  const payload = decryptClientPayload(extractCiphertext(file.text), secretKey);
  return { clientId: id, path, payload, fetchedAt: now.toISOString() };
}
