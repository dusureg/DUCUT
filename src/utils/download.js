/** Offers `content` to the user as a file download. Returns false if the browser has no Blob/URL support. */
export function downloadText(filename, content, mime = 'text/plain;charset=utf-8', doc = globalThis.document) {
  if (!doc || typeof Blob === 'undefined' || !globalThis.URL?.createObjectURL) return false;
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = doc.createElement('a');
  link.href = url;
  link.download = filename;
  doc.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * A file name made from free text (a project or cut list name): letters and digits of any language are kept,
 * everything else becomes a hyphen, and the result is never empty or longer than 80 characters.
 */
export function safeFileName(text, fallback = 'file') {
  const cleaned = String(text ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._]+/gu, '-')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 80)
    .replace(/[-._]+$/g, '');
  return cleaned === '' ? fallback : cleaned;
}
