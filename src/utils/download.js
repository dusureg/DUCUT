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
