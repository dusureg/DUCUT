/** SHA-256 hex digest of a string, computed with Web Crypto. */
export async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle) {
    throw new Error('Web Crypto is not available in this browser');
  }
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
