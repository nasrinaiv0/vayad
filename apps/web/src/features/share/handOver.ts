/** Opens another app. A web address gets its own tab, so Vayad stays open behind it. */
export function openExternal(href: string) {
  if (href.startsWith('https:')) { window.open(href, '_blank', 'noopener,noreferrer'); return; }
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noopener noreferrer';
  link.click();
}

/**
 * Safari accepts a clipboard write only while the tap is being handled, so hand it the pending
 * check. If the check fails, the browser copies nothing.
 */
export async function copyWhenApproved(text: string, approved: Promise<void>) {
  if (typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function') {
    const content = approved.then(() => new Blob([text], {type: 'text/plain'}));
    return navigator.clipboard.write([new ClipboardItem({'text/plain': content})]);
  }
  await approved;
  return navigator.clipboard.writeText(text);
}
