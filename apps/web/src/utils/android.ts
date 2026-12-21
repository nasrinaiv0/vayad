/** The installed shell supplies a marker even when the native bridge fails to initialize. */
type Vault = {
  read(): Promise<{value: string | null}>;
  write(input: {value: string}): Promise<void>;
  clear(): Promise<void>;
};
type Picker = {
  choose(input: {filename: string}): Promise<{ticket?: string; cancelled?: boolean}>;
  save(input: {ticket: string; content: string}): Promise<void>;
};
const shell = typeof window === 'undefined' ? undefined :
  (window as Window & {Capacitor?: {getPlatform?: () => string; Plugins?: {VayadSecureSession?: Vault; VayadPDF?: Picker}}}).Capacitor;
export const android = typeof document !== 'undefined' &&
  (document.querySelector('meta[name="vayad-android"]') !== null || shell?.getPlatform?.() === 'android');
export const androidSessionKey = 'vayad-android-session-v1';

function sessionStore(bridge: Vault | undefined) {
  if (!bridge || ![bridge.read, bridge.write, bridge.clear].every(fn => typeof fn === 'function')) return null;
  // The Keystore bridge holds exactly one session. Ephemeral PKCE values and
  // SDK auxiliaries must never overwrite or remove it.
  const temporary = new Map<string, string>();
  return {
    async getItem(key: string): Promise<string | null> {
      if (key !== androidSessionKey) return temporary.get(key) ?? null;
      const {value} = await bridge.read();
      if (value !== null && typeof value !== 'string') throw new Error('Secure storage unavailable.');
      return value;
    },
    async setItem(key: string, value: string) {
      if (key === androidSessionKey) await bridge.write({value});
      else temporary.set(key, value);
    },
    async removeItem(key: string) {
      if (key === androidSessionKey) {
        await bridge.clear();
        temporary.clear();
      } else temporary.delete(key);
    },
  };
}

export const androidStorage = android ? sessionStore(shell?.Plugins?.VayadSecureSession) : null;

export async function saveAndroidJson(filename: string, content: string, verify: () => void | Promise<void>) {
  const picker = shell?.Plugins?.VayadPDF;
  if (!picker || typeof picker.choose !== 'function' || typeof picker.save !== 'function' ||
      new Blob([content]).size > 12 * 1024 * 1024) throw new Error('Use the web workspace for this export.');
  // Never pass financial data into the picker or Android's activity state.
  const {ticket, cancelled} = await picker.choose({filename});
  if (cancelled) return 'Export cancelled.';
  if (!ticket || typeof ticket !== 'string') throw new Error('Choose a destination again.');
  await verify();
  await picker.save({ticket, content});
  return 'File saved.';
}
