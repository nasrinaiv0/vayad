import {useDeviceRecords} from './deviceRecords';
import {createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';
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
export function clearProfile(owner: string): void {
  try { localStorage.removeItem(profileKey(owner)); } catch { /* storage unavailable */ }
}

function readLocal(owner: string): BusinessProfile | null {
  try { return parseProfile(JSON.parse(localStorage.getItem(profileKey(owner)) ?? 'null')); } catch { return null; }
}

export type ProfileState = {status: 'loading'} | {status: 'ready'; profile: BusinessProfile | null};
interface ProfileContextValue {
  state: ProfileState;
  save: (profile: BusinessProfile) => Promise<'saved' | 'device-only'>;
  /** Removes this account's device copy (Clear data). A signed-in account keeps its saved copy. */
  forgetOnDevice: () => void;
}
const ProfileContext = createContext<ProfileContextValue | null>(null);

/** Device copy per account, mirrored to the owner-only business_profiles table when signed in. */
export function ProfileProvider({owner, user, children, available=true}: {owner: string; user: User | null; children: ReactNode; available?:boolean}) {
  const {assertCurrent} = useDeviceRecords();
  const [state, setState] = useState<ProfileState>(() => user ? {status: 'loading'} : {status: 'ready', profile: available ? readLocal(owner) : null});

  useEffect(() => {
    if (!user || !workspace) return undefined;
    let live = true;
    void workspace.from('business_profiles').select('profile').eq('owner_id', user.id).maybeSingle().then(({data, error}) => {
      if (!live) return;
      const remote = !error && data ? parseProfile((data as {profile: unknown}).profile) : null;
      setState({status: 'ready', profile: remote ?? readLocal(owner)});
    });
    return () => { live = false; };
  }, [owner, user, available]);

  const save = useCallback(async (profile: BusinessProfile) => {
    if (!available) return 'device-only' as const;
    assertCurrent();
    try { localStorage.setItem(profileKey(owner), JSON.stringify(profile)); } catch { /* storage unavailable */ }
    setState({status: 'ready', profile});
    if (!user || !workspace) return 'device-only' as const;
    const {error} = await workspace.from('business_profiles').upsert({owner_id: user.id, profile, updated_at: new Date().toISOString()});
    return error ? 'device-only' as const : 'saved' as const;
  }, [owner, user, available, assertCurrent]);

  const forgetOnDevice = useCallback(() => {
    clearProfile(owner);
    if (!user) setState({status: 'ready', profile: null});
  }, [owner, user, available]);

  const value = useMemo(() => ({state, save, forgetOnDevice}), [state, save, forgetOnDevice]);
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
