/**
 * Opens another app. A web address gets its own tab, so Vayad stays open behind it. Answers false when the browser kept
 * the tab closed: Safari does that once the access check took longer than the tap. Asked with "noopener" it wouldn't
 * tell, so the way back is cut here instead. The page sends no referrer anyway.
 */
export function openExternal(href: string): boolean {
  if (href.startsWith('https:')) {
    const tab = window.open(href, '_blank');
    if (tab) tab.opener = null;
    // The Android app hands the address to the phone and has no tab to show for it.
    return tab !== null || 'Capacitor' in window;
  }
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noopener noreferrer';
  link.click();
  return true;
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
