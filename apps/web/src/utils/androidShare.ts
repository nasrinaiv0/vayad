import {android} from './android';

interface ShareWindow {share(input: {title?: string; text?: string; name?: string; base64?: string}): Promise<void>}
const LARGEST_BYTES = 12 * 1024 * 1024;

function shareWindow(): ShareWindow | undefined {
  const plugin = (window as Window & {Capacitor?: {Plugins?: {VayadPDF?: Partial<ShareWindow>}}}).Capacitor?.Plugins?.VayadPDF;
  const open = plugin?.share;
  // Called on the plugin itself: Capacitor's methods read their own object.
  return plugin && typeof open === 'function' ? {share: input => open.call(plugin, input)} : undefined;
}

/** One PDF, or a text. Anything else is refused here, before the person sees a window that would not work. */
function fits(data?: ShareData): boolean {
  const files = data?.files ?? [];
  const [file] = files;
  if (!file) return Boolean(data?.text);
  return files.length === 1 && file.type === 'application/pdf' && file.size <= LARGEST_BYTES;
}

async function base64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const CHUNK = 0x8000;
  let text = '';
  for (let at = 0; at < bytes.length; at += CHUNK) text += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  return btoa(text);
}

/**
 * The web page inside the Android app has no share window. This offers Android's own under the name every browser
 * uses, so sending works the same everywhere. An older app without it keeps saving and copying.
 */
export function offerSharing(): void {
  if (!android || typeof navigator.share === 'function') return;
  const bridge = shareWindow();
  if (!bridge) return;
  const share = async (data?: ShareData): Promise<void> => {
    if (!data || !fits(data)) throw new TypeError('Share one PDF or a text.');
    const [file] = data.files ?? [];
    await bridge.share({
      ...(data.title ? {title: data.title} : {}),
      ...(file ? {name: file.name, base64: await base64(file)} : {}),
      ...(data.text ? {text: data.text} : {}),
    });
  };
  Object.defineProperties(navigator, {
    share: {configurable: true, value: share},
    canShare: {configurable: true, value: fits},
  });
}
