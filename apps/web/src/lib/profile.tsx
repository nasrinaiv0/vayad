import {useDeviceRecords} from './deviceRecords';
import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {workspace} from '../utils/supabase/client';
import {isDraftLogo} from './draftLogo';
import {isBackground} from '../features/design/background';
import {isPaymentMethod, MAX_METHODS, methodsText, type PaymentMethod} from '../features/design/scan';
import {isTemplateSpec, type DesignCategory, type TemplateSpec} from '../features/design/spec';

export type UseType = 'business' | 'personal';
export const BUSINESS_TYPES = ['Sole proprietorship', 'Partnership', 'Corporation', 'Cooperative', 'Freelancer', 'Non-profit', 'Other'] as const;
export const CATEGORIES: ReadonlyArray<{value: DesignCategory; label: string; subtitle: string}> = [
  {value: 'consulting', label: 'Consulting & advisory', subtitle: 'Professional services'},
  {value: 'creative', label: 'Creative & design studio', subtitle: 'Creative services'},
  {value: 'hospitality', label: 'Hotel & hospitality', subtitle: 'Hospitality'},
  {value: 'wellness', label: 'Spa, salon & wellness', subtitle: 'Wellness services'},
  {value: 'legal', label: 'Legal & accounting', subtitle: 'Professional services'},
  {value: 'retail', label: 'Retail & boutique', subtitle: 'Retail'},
  {value: 'interiors', label: 'Interiors & architecture', subtitle: 'Design & build'},
  {value: 'food', label: 'Food & beverage', subtitle: 'Food & beverage'},
  {value: 'construction', label: 'Construction & trades', subtitle: 'Construction services'},
  {value: 'health', label: 'Health & clinics', subtitle: 'Health services'},
  {value: 'technology', label: 'Technology & software', subtitle: 'Technology services'},
  {value: 'education', label: 'Education & training', subtitle: 'Education'},
  {value: 'events', label: 'Events & weddings', subtitle: 'Events'},
  {value: 'logistics', label: 'Logistics & transport', subtitle: 'Logistics'},
  {value: 'other', label: 'Something else', subtitle: ''},
];

export interface BusinessProfile {
  use: UseType;
  name: string;
  tagline: string;
  businessType: string;
  category: DesignCategory;
  email: string;
  phone: string;
  address: string;
  website: string;
  taxId: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  /** Up to three ways to pay with their QR codes (Premium). The bank fields above belong to every plan. */
  paymentMethods: PaymentMethod[];
  /** The owner's own terms and policies, printed on every new invoice. */
  policies: string;
  logo: string;
  brandColours: string[];
  design: TemplateSpec | null;
  /** Page background made for `design`, or empty. */
  background: string;
}

export const emptyProfile = (use: UseType): BusinessProfile => ({
  use, name: '', tagline: '', businessType: '', category: use === 'personal' ? 'personal' : 'consulting', email: '', phone: '',
  address: '', website: '', taxId: '', bankName: '', accountName: '', accountNumber: '', paymentMethods: [], policies: '', logo: '', brandColours: [], design: null, background: '',
});

const LIMITS: Partial<Record<keyof BusinessProfile, number>> = {
  name: 80, tagline: 60, businessType: 40, email: 254, phone: 32, address: 240, website: 120, taxId: 32,
  bankName: 60, accountName: 80, accountNumber: 40, policies: 1000,
};

/** Profiles come from device storage or the database: accept only well-formed, bounded values. */
export function parseProfile(value: unknown): BusinessProfile | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.use !== 'business' && v.use !== 'personal') return null;
  const base = emptyProfile(v.use);
  const text = (key: keyof typeof LIMITS) => typeof v[key] === 'string' ? (v[key] as string).slice(0, LIMITS[key]) : '';
  const category = CATEGORIES.some(c => c.value === v.category) || v.category === 'personal' ? v.category as DesignCategory : base.category;
  return {
    ...base, category,
    name: text('name'), tagline: text('tagline'), businessType: text('businessType'), email: text('email'), phone: text('phone'),
    address: text('address'), website: text('website'), taxId: text('taxId'), bankName: text('bankName'),
    accountName: text('accountName'), accountNumber: text('accountNumber'), policies: text('policies'),
    paymentMethods: Array.isArray(v.paymentMethods) ? v.paymentMethods.filter(isPaymentMethod).slice(0, MAX_METHODS) : [],
    logo: typeof v.logo === 'string' && isDraftLogo(v.logo) ? v.logo : '',
    brandColours: Array.isArray(v.brandColours) ? v.brandColours.filter((c): c is string => typeof c === 'string' && /^#[0-9A-F]{6}$/i.test(c)).slice(0, 3) : [],
    design: isTemplateSpec(v.design) ? v.design : null,
    background: isTemplateSpec(v.design) && isBackground(v.background) ? v.background : '',
  };
}

/** How clients pay this business, in the words printed on its invoices. */
export function paymentText(p: BusinessProfile, premium: boolean): string {
  if (premium && p.paymentMethods.length) return methodsText(p.paymentMethods);
  return [p.bankName && 'Bank: ' + p.bankName, p.accountName && 'Account name: ' + p.accountName,
    p.accountNumber && 'Account no.: ' + p.accountNumber].filter(Boolean).join('\n');
}

export const profileKey = (owner: string) => 'vayad.profile.' + owner;
/** What a save changed and the account doesn't have yet. It is sent the next time the profile loads. */
const waitingKey = (owner: string) => 'vayad.profile-waiting.' + owner;
export function clearProfile(owner: string): void {
  try { for (const key of [profileKey(owner), waitingKey(owner)]) localStorage.removeItem(key); } catch { /* storage unavailable */ }
}
function readWaiting(owner: string): Partial<BusinessProfile> | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(waitingKey(owner)) ?? 'null');
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function readLocal(owner: string): BusinessProfile | null {
  try { return parseProfile(JSON.parse(localStorage.getItem(profileKey(owner)) ?? 'null')); } catch { return null; }
}

/** What a save changes. A background belongs to its design, so the two always go together. */
export function changedFields(from: BusinessProfile, to: BusinessProfile): Partial<BusinessProfile> {
  const before = new Map<string, unknown>(Object.entries(from));
  const changed: Partial<BusinessProfile> = Object.fromEntries(Object.entries(to).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before.get(key))));
  return changed.design === undefined ? changed : {...changed, background: to.background};
}

/**
 * What the account holds: null when there is nothing yet. Rejects when that can't be told, so nobody takes it for nothing.
 * `patient` waits a few seconds for a busy service.
 */
async function readAccount(user: User, patient: boolean): Promise<BusinessProfile | null> {
  if (!workspace) throw new Error('No storage');
  const {data, error} = await workspace.from('business_profiles').select('profile').eq('owner_id', user.id).retry(patient).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const profile = parseProfile(data.profile);
  if (!profile) throw new Error('Unreadable profile');
  return profile;
}

/** `failed`: there may be a profile, but it didn't load. Nothing asks for the details again or writes over them then. */
export type ProfileState = {status: 'loading'} | {status: 'failed'} | {status: 'ready'; profile: BusinessProfile | null};
interface ProfileContextValue {
  state: ProfileState;
  /** Loads the profile again after it failed. */
  retry: () => void;
  /** Writes what is different from the profile the caller got, on top of what the account holds by now. */
  save: (profile: BusinessProfile) => Promise<'saved' | 'device-only'>;
  /** Removes this account's device copy (Clear data). A signed-in account keeps its saved copy. */
  forgetOnDevice: () => void;
}
const ProfileContext = createContext<ProfileContextValue | null>(null);

/** Device copy per account, mirrored to the owner-only business_profiles table when signed in. */
export function ProfileProvider({owner, user, children, available=true}: {owner: string; user: User | null; children: ReactNode; available?:boolean}) {
  const {assertCurrent} = useDeviceRecords();
  const [state, setState] = useState<ProfileState>(() => user ? {status: 'loading'} : {status: 'ready', profile: available ? readLocal(owner) : null});

  const [attempt, setAttempt] = useState(0);
  /** The last profile the account is known to hold. Everything since then still has to reach it. */
  const synced = useRef<BusinessProfile | null>(null);
  const saves = useRef<{count: number; last: Promise<unknown>}>({count: 0, last: Promise.resolve()});

  /** Writes what `next` changes on top of what the account holds by now. Answers null when it didn't get there: the changes go on waiting. */
  const send = useCallback(async (user: User, next: BusinessProfile): Promise<BusinessProfile | null> => {
    const changes = {...readWaiting(owner), ...changedFields(synced.current ?? emptyProfile(next.use), next)};
    const stillHere = () => { try { assertCurrent(); return true; } catch { return false; } };
    // Kept first, so a page that closes in the middle sends it the next time.
    try { if (stillHere()) localStorage.setItem(waitingKey(owner), JSON.stringify(changes)); } catch { /* storage unavailable */ }
    try {
      if (!workspace) throw new Error('No storage');
      const remote = await readAccount(user, false);
      const profile = remote ? parseProfile({...remote, ...changes}) ?? next : next;
      const {error} = await workspace.from('business_profiles').upsert({owner_id: user.id, profile, updated_at: new Date().toISOString()});
      if (error) throw error;
      synced.current = profile;
      if (stillHere()) localStorage.removeItem(waitingKey(owner));
      return profile;
    } catch {
      return null;
    }
  }, [owner, assertCurrent]);

  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    readAccount(user, true).then(remote => {
      if (!live) return;
      synced.current = remote;
      // A save that stayed on this device is still the newest word on what it changed.
      const waiting = remote && readWaiting(owner);
      const profile = waiting ? parseProfile({...remote, ...waiting}) ?? remote : remote ?? readLocal(owner);
      setState({status: 'ready', profile});
      if (waiting && profile) saves.current.last = saves.current.last.then(() => send(user, profile));
    }).catch(() => {
      if (!live) return;
      const local = readLocal(owner);
      synced.current = local;
      setState(local ? {status: 'ready', profile: local} : {status: 'failed'});
    });
    return () => { live = false; };
  }, [owner, user, available, attempt, send]);
  // Another tab saved. The account's copy stays the one this tab last read, so a save here still counts as its own.
  useEffect(() => {
    if (!available) return undefined;
    const changed = (event: StorageEvent) => {
      const profile = event.key === profileKey(owner) ? readLocal(owner) : null;
      if (profile) setState({status: 'ready', profile});
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [owner, available]);
  const retry = useCallback(() => {
    setState({status: 'loading'});
    setAttempt(n => n + 1);
  }, []);

  const failed = state.status === 'failed';
  const save = useCallback((next: BusinessProfile) => {
    if (!available) return Promise.resolve('device-only' as const);
    if (failed) return Promise.reject(new Error('The profile did not load.'));
    const show = (profile: BusinessProfile) => {
      assertCurrent();
      try { localStorage.setItem(profileKey(owner), JSON.stringify(profile)); } catch { /* storage unavailable */ }
      setState({status: 'ready', profile});
    };
    try { show(next); } catch (error) { return Promise.reject(error); }
    if (!user || !workspace) return Promise.resolve('device-only' as const);
    // One after the other, so each save starts from what the one before it wrote.
    const turn = ++saves.current.count;
    const saved = saves.current.last.then(async () => {
      const profile = await send(user, next);
      if (!profile) return 'device-only' as const;
      // A later save already shows more than this one wrote.
      if (turn === saves.current.count) { try { show(profile); } catch { /* the person has left */ } }
      return 'saved' as const;
    });
    saves.current.last = saved.catch(() => undefined);
    return saved;
  }, [owner, user, available, failed, assertCurrent, send]);

  const forgetOnDevice = useCallback(() => {
    clearProfile(owner);
    if (!user) setState({status: 'ready', profile: null});
  }, [owner, user, available]);

  const value = useMemo(() => ({state, retry, save, forgetOnDevice}), [state, retry, save, forgetOnDevice]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

/** The saved profile, or null while there is none. Also for the pages people see before they sign in. */
export function useSavedProfile(): BusinessProfile | null {
  const state = useContext(ProfileContext)?.state;
  return state?.status === 'ready' ? state.profile : null;
}
export function useProfile(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error('useProfile must be used inside ProfileProvider');
  return value;
}

export const categorySubtitle = (category: DesignCategory) => CATEGORIES.find(c => c.value === category)?.subtitle ?? '';
