import {useSyncExternalStore} from 'react';
import type {components} from '../schema';

export type PlayCatalog = components['schemas']['PlayCatalog'] | components['schemas']['LivePlayCatalog'];
export type PlayTerm = 'annual' | 'monthly';
export type PlayPrices = Record<PlayTerm,string>;
type PlayResult = {status:'purchased';token:string} | {status:'empty'|'cancelled'|'pending'|'changed'|'wrongAccount'};
interface PlayBilling {
  offers(catalog:PlayCatalog): Promise<PlayPrices>;
  buy(input:PlayCatalog & {plan:PlayTerm;price:string}): Promise<PlayResult>;
  restore(catalog:PlayCatalog): Promise<PlayResult>;
}


/** The installed shell supplies a marker even when the native bridge fails to initialize. */
type Vault = {
  openProvider(input:{provider:'apple'|'google'}): Promise<void>;
  cancelProvider(): Promise<void>;
  takeProvider(): Promise<{code?:string;verifier?:string;retry?:boolean}>;
  read(): Promise<{value: string | null}>;
  write(input: {value: string}): Promise<void>;
  clear(): Promise<void>;
};
type Picker = {
  choose(input: {filename: string}): Promise<{ticket?: string; cancelled?: boolean}>;
  save(input: {ticket: string; content: string}): Promise<void>;
};
/** Part of Capacitor itself. DARK means light icons, for a dark page. */
type Bars = {
  setStyle(input: {style: 'DARK' | 'LIGHT'}): Promise<void>;
  hide?: () => Promise<void>;
  show?: () => Promise<void>;
};
type Weather = {
  forecast(input:{initial:boolean}): Promise<{state:'ready';forecasts:{time:string;symbol:string}[];refreshAfter:number}|{state:'denied'|'unavailable'}>;
  cancel(): Promise<void>;
};
const shell = typeof window === 'undefined' ? undefined :
  (window as Window & {Capacitor?: {getPlatform?: () => string; Plugins?: {VayadSecureSession?: Vault; VayadPlayCheckout?: PlayBilling; VayadWeather?: Weather; VayadPDF?: Picker; SystemBars?: Bars}}}).Capacitor;
export const androidWeather = shell?.getPlatform?.()==='android' ? shell.Plugins?.VayadWeather : undefined;
export const android = typeof document !== 'undefined' &&
  (document.querySelector('meta[name="vayad-android"]') !== null || shell?.getPlatform?.() === 'android');
if (android) document.documentElement.dataset.android = 'true';
/** Keeps the clock, the battery and the navigation bar readable over a dark or a light page. */
export function darkBars(dark: boolean): void {
  void shell?.Plugins?.SystemBars?.setStyle({style: dark ? 'DARK' : 'LIGHT'}).catch(() => undefined);
}
// Android can draw the phone's pale system background around the black film.
// Only go full-screen on shells that can also restore both bars when the film ends.
export function filmFullScreen(active: boolean): void {
  const bars = android && shell?.Plugins?.SystemBars;
  if (bars && bars.hide && bars.show) void (active ? bars.hide() : bars.show()).catch(() => undefined);
}
export const playBilling = shell?.getPlatform?.()==='android' ? shell.Plugins?.VayadPlayCheckout : undefined;
export const androidSessionKey = 'vayad-android-session-v1';

// The SDK must get an initial result even when Android cannot unlock the vault.
// Keep a failure distinct from an empty vault and never retry against web storage.
let vaultBlocked = false;
let hasCredentials = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function blockVault() {
  hasCredentials = false;
  vaultBlocked = true;
  listeners.forEach(listener => listener());
}
export const androidSessionPresent = () => hasCredentials && !vaultBlocked;
export const isVaultBlocked = () => vaultBlocked;
export const useVaultBlocked = () => useSyncExternalStore(subscribe, isVaultBlocked);

async function bounded<T>(request:Promise<T>): Promise<T> {
  let timeout:number|undefined;
  const limit = new Promise<never>((_, reject) => {
    timeout = window.setTimeout(() => reject(new Error('Storage timeout')), 10000);
  });
  try { return await Promise.race([request,limit]); }
  finally { window.clearTimeout(timeout); }
}

export async function resetSavedSignIn() {
  const vault = shell?.Plugins?.VayadSecureSession;
  if (!vaultBlocked || !vault) throw new Error('No vault to reset.');
  await bounded(vault.clear());
}

function isStoredSession(value:unknown):value is string {
  if (typeof value !== 'string') return false;
  const saved:unknown = JSON.parse(value);
  return !!saved && typeof saved === 'object' && 'access_token' in saved &&
    typeof saved.access_token === 'string' && !!saved.access_token &&
    'refresh_token' in saved && typeof saved.refresh_token === 'string' && !!saved.refresh_token &&
    'expires_at' in saved && typeof saved.expires_at === 'number' && Number.isFinite(saved.expires_at);
}

function sessionStore(bridge: Vault | undefined) {
  if (!bridge || ![bridge.read, bridge.write, bridge.clear].every(fn => typeof fn === 'function')) return null;
  // The Keystore bridge holds exactly one session. Ephemeral PKCE values and
  // SDK auxiliaries must never overwrite or remove it.
  const temporary = new Map<string, string>();
  return {
    async getItem(key: string): Promise<string | null> {
      if (key !== androidSessionKey) return temporary.get(key) ?? null;
      if (vaultBlocked) return null;
      try {
        const {value} = await bounded(bridge.read());
        if (value !== null && !isStoredSession(value)) throw new Error('Invalid saved session.');
        hasCredentials = value !== null;
        return value;
      } catch {
        blockVault();
        return null;
      }
    },
    async setItem(key: string, value: string) {
      if (key !== androidSessionKey) { temporary.set(key,value); return; }
      if (vaultBlocked) throw new Error('Storage unavailable.');
      try {
        // Supabase also returns credentials for the provider’s own APIs.
        // Vayad never uses them. Keep them off the bridge and out of the 16 KiB vault.
        const session:unknown = JSON.parse(value);
        if (!session || typeof session !== 'object' || Array.isArray(session)) throw new Error('Invalid session.');
        if ('provider_token' in session) delete session.provider_token;
        if ('provider_refresh_token' in session) delete session.provider_refresh_token;
        await bounded(bridge.write({value:JSON.stringify(session)}));
        hasCredentials = true;
      } catch {
        blockVault();
        throw new Error('Could not save sign-in.');
      }
    },
    async removeItem(key: string) {
      if (key === androidSessionKey) {
        if (vaultBlocked) return;
        hasCredentials = false;
        temporary.clear();
        try { await bounded(bridge.clear()); }
        catch {
          blockVault();
          throw new Error('Could not remove sign-in.');
        }
      } else temporary.delete(key);
    },
  };
}

const providers = android ? shell?.Plugins?.VayadSecureSession : undefined;
export async function openAndroidProvider(provider:'apple'|'google') {
  if (!providers?.openProvider) return false;
  await bounded(providers.openProvider({provider}));
  return true;
}

export async function cancelAndroidProvider() {
  if (providers?.cancelProvider) await bounded(providers.cancelProvider());
}

export async function takeAndroidProvider() {
  return providers?.takeProvider ? bounded(providers.takeProvider()) : null;
}

export const androidStorage = android ? sessionStore(shell?.Plugins?.VayadSecureSession) : null;

export async function saveAndroidJson(filename: string, content: string, verify: () => void | Promise<void>) {
  const picker = shell?.Plugins?.VayadPDF;
  if (!picker || typeof picker.choose !== 'function' || typeof picker.save !== 'function' ||
      new Blob([content]).size > 12 * 1024 * 1024) throw new Error('Use the web workspace for this export.');
  // Never pass financial data into the picker or Android's activity state.
  const {ticket, cancelled} = await picker.choose({filename});
  if (cancelled) return 'Export canceled.';
  if (!ticket || typeof ticket !== 'string') throw new Error('Choose a destination again.');
  await verify();
  await picker.save({ticket, content});
  return 'File saved.';
}
